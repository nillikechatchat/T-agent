import { describe, expect, it, vi, beforeEach } from 'vitest'
import {
  getRouteConfig,
  inferTaskTypeFromMessages,
  resolveRoute,
  resolveSmartRouteCandidates,
} from '@/lib/protocol-stack/route-engine'
import { recordAudit, queryAuditLogs } from '@/lib/protocol-stack/audit-log'
import { getAgentCardByWellKnown } from '@/lib/protocol-stack/agent-card'
import {
  mergeDiscoveredModels,
  parseRemoteModelsPayload,
} from '@/lib/provider-discovery'

vi.mock('@/lib/db', () => ({
  db: {
    modelRoute: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
    modelProvider: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
    modelCallLog: { create: vi.fn(), findMany: vi.fn() },
    customProvider: { findMany: vi.fn(), findUnique: vi.fn() },
    setting: { findUnique: vi.fn() },
    auditLog: { create: vi.fn(), findMany: vi.fn() },
    agentCard: { findFirst: vi.fn(), upsert: vi.fn(), updateMany: vi.fn() },
    agent: { findFirst: vi.fn() },
  },
}))

describe('route-engine', () => {
  beforeEach(() => vi.clearAllMocks())

  it('should resolve route for specific task type', async () => {
    const { db } = await import('@/lib/db')
    vi.mocked(db.modelRoute.findFirst).mockResolvedValueOnce({
      providerId: 'p1', modelName: 'gpt-4', maxTokens: 4096, temperature: 0.3,
    } as never)
    const route = await resolveRoute('code')
    expect(route).toEqual({ providerId: 'p1', modelName: 'gpt-4', maxTokens: 4096, temperature: 0.3 })
  })

  it('should fallback to general task type when specific route not found', async () => {
    const { db } = await import('@/lib/db')
    vi.mocked(db.modelRoute.findFirst).mockResolvedValueOnce(null)
    vi.mocked(db.modelRoute.findFirst).mockResolvedValueOnce({
      providerId: 'p2', modelName: 'claude-3', maxTokens: 8192, temperature: 0.7,
    } as never)
    const route = await resolveRoute('code')
    expect(route).toEqual({ providerId: 'p2', modelName: 'claude-3', maxTokens: 8192, temperature: 0.7 })
  })

  it('should return null when no routes found', async () => {
    const { db } = await import('@/lib/db')
    vi.mocked(db.modelRoute.findFirst).mockResolvedValue(null)
    const route = await resolveRoute('code')
    expect(route).toBeNull()
  })

  it('should rank healthy provider above degraded provider via MoonBit smart router', async () => {
    const { db } = await import('@/lib/db')
    vi.mocked(db.customProvider.findMany).mockResolvedValueOnce([
      {
        id: 'prov-degraded',
        name: '异常通道',
        baseUrl: 'https://bad.example.com/v1',
        apiKey: 'sk-1',
        enabled: true,
        models: JSON.stringify([{ id: 'deepseek-chat', name: 'DeepSeek V3', inputPrice: 2, outputPrice: 8 }]),
      },
      {
        id: 'prov-healthy',
        name: '健康通道',
        baseUrl: 'https://good.example.com/v1',
        apiKey: 'sk-2',
        enabled: true,
        models: JSON.stringify([{ id: 'deepseek-chat', name: 'DeepSeek V3', inputPrice: 2, outputPrice: 8 }]),
      },
    ] as never)
    vi.mocked(db.modelRoute.findMany).mockResolvedValueOnce([] as never)
    vi.mocked(db.modelCallLog.findMany).mockResolvedValueOnce([
      { providerId: 'prov-degraded', modelName: 'deepseek-chat', success: false, latencyMs: 1200 },
      { providerId: 'prov-degraded', modelName: 'deepseek-chat', success: false, latencyMs: 1200 },
      { providerId: 'prov-degraded', modelName: 'deepseek-chat', success: false, latencyMs: 1200 },
      { providerId: 'prov-healthy', modelName: 'deepseek-chat', success: true, latencyMs: 320 },
    ] as never)

    const result = await resolveSmartRouteCandidates({
      requestedModel: 'custom:prov-degraded:deepseek-chat',
      taskType: 'code',
      strategy: 'weighted_score',
    })

    expect(result.candidates).toHaveLength(2)
    expect(result.candidates[0].providerId).toBe('prov-healthy')
    expect(result.candidates[0].healthy).toBe(true)
    expect(result.candidates[1].providerId).toBe('prov-degraded')
    expect(result.candidates[1].healthy).toBe(false)
  })

  it('should infer taskType from user message', () => {
    expect(
      inferTaskTypeFromMessages([{ role: 'user', content: '请帮我调试这段 TypeScript 代码报错' }])
    ).toBe('code')
    expect(
      inferTaskTypeFromMessages([{ role: 'user', content: '调研一下最新的大模型论文趋势' }])
    ).toBe('research')
  })

  it('should fall back to other models of the same task type when requested model is unavailable', async () => {
    const { db } = await import('@/lib/db')
    vi.mocked(db.customProvider.findMany).mockResolvedValueOnce([
      {
        id: 'prov-a',
        name: '服务商 A',
        baseUrl: 'https://a.example.com/v1',
        apiKey: 'sk-1',
        enabled: true,
        models: JSON.stringify([{ id: 'general-chat', name: 'General Chat' }]),
      },
      {
        id: 'prov-b',
        name: '服务商 B',
        baseUrl: 'https://b.example.com/v1',
        apiKey: 'sk-2',
        enabled: true,
        models: JSON.stringify([{ id: 'code-coder', name: 'Code Coder' }]),
      },
    ] as never)
    vi.mocked(db.modelRoute.findMany).mockResolvedValueOnce([] as never)
    vi.mocked(db.modelCallLog.findMany).mockResolvedValueOnce([] as never)

    const result = await resolveSmartRouteCandidates({
      requestedModel: 'custom:prov-a:missing-model',
      taskType: 'code',
      strategy: 'weighted_score',
    })

    expect(result.candidates.length).toBeGreaterThan(0)
    expect(result.candidates.map((item) => item.modelId)).toContain('code-coder')
  })
})

describe('provider-discovery', () => {
  it('parses OpenAI and OpenRouter /models responses and preserves custom pricing on merge', () => {
    const parsed = parseRemoteModelsPayload({
      object: 'list',
      data: [
        {
          id: 'deepseek/deepseek-chat',
          name: 'DeepSeek V3',
          context_length: 64000,
          pricing: { prompt: '0.000002', completion: '0.000008' },
        },
        { id: 'gpt-4o-mini', owned_by: 'openai' },
      ],
    })
    expect(parsed).toHaveLength(2)
    expect(parsed[0]).toMatchObject({
      id: 'deepseek/deepseek-chat',
      name: 'DeepSeek V3',
      inputPrice: 2,
      outputPrice: 8,
      contextWindow: 64000,
    })

    const merged = mergeDiscoveredModels(
      [{ id: 'gpt-4o-mini', name: '我的自定义名称', inputPrice: 1, outputPrice: 4 }],
      parsed
    )
    expect(merged.addedCount).toBe(1)
    expect(merged.merged).toHaveLength(2)
    expect(merged.merged[0].name).toBe('我的自定义名称')
    expect(merged.merged[0].inputPrice).toBe(1)
  })
})

describe('audit-log', () => {
  beforeEach(() => vi.clearAllMocks())

  it('should record audit log with all fields', async () => {
    const { db } = await import('@/lib/db')
    await recordAudit({
      agentId: 'a1', userId: 'u1', action: 'tool.call',
      resource: 'tool/search', details: { query: 'test' },
      ipAddress: '127.0.0.1', userAgent: 'Mozilla/5.0',
    })
    expect(db.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ agentId: 'a1', action: 'tool.call' }),
    }))
  })

  it('should query audit logs with filters', async () => {
    const { db } = await import('@/lib/db')
    vi.mocked(db.auditLog.findMany).mockResolvedValueOnce([{ id: 'log1', action: 'tool.call' }] as never)
    const logs = await queryAuditLogs({ agentId: 'a1', limit: 10 })
    expect(logs.length).toBe(1)
  })

  it('写入失败不应抛出异常（审计不阻断业务流程）', async () => {
    const { db } = await import('@/lib/db')
    vi.mocked(db.auditLog.create).mockRejectedValueOnce(new Error('db down') as never)
    await expect(recordAudit({ action: 'auth.login.failed', resource: 'user:x' })).resolves.toBeUndefined()
  })

  it('limit 被限制在 1-1000 之间', async () => {
    const { db } = await import('@/lib/db')
    vi.mocked(db.auditLog.findMany).mockResolvedValue([] as never)

    await queryAuditLogs({ limit: 99999 })
    expect(db.auditLog.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 1000 }))

    await queryAuditLogs({ limit: 0 })
    expect(db.auditLog.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }))

    await queryAuditLogs({ limit: -5 })
    expect(db.auditLog.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 1 }))
  })
})

describe('agent-card', () => {
  beforeEach(() => vi.clearAllMocks())

  it('should auto-generate card when none exists', async () => {
    const { db } = await import('@/lib/db')
    vi.mocked(db.agent.findFirst).mockResolvedValueOnce({ id: 'a1', name: 'Test Agent', description: 'A test agent', capabilities: 'chat,tool_call', status: 'active' } as never)
    vi.mocked(db.agentCard.findFirst).mockResolvedValueOnce(null)
    const card = await getAgentCardByWellKnown('a1')
    expect(card).not.toBeNull()
    expect(card!.name).toBe('Test Agent')
    expect(card!.capabilities).toEqual(['chat', 'tool_call'])
  })

  it('should return null when agent not found', async () => {
    const { db } = await import('@/lib/db')
    vi.mocked(db.agent.findFirst).mockResolvedValueOnce(null)
    const card = await getAgentCardByWellKnown('missing')
    expect(card).toBeNull()
  })
})
