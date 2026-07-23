import { describe, expect, it, vi, beforeEach } from 'vitest'
import { getRouteConfig, resolveRoute } from '@/lib/protocol-stack/route-engine'
import { recordAudit, queryAuditLogs } from '@/lib/protocol-stack/audit-log'
import { getAgentCardByWellKnown } from '@/lib/protocol-stack/agent-card'

vi.mock('@/lib/db', () => ({
  db: {
    modelRoute: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
    modelProvider: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
    modelCallLog: { create: vi.fn(), findMany: vi.fn() },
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
