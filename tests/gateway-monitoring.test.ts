import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  checkGatewayRequest,
  acquireGatewaySlot,
  getCircuitSnapshots,
  isCircuitOpen,
  recordCircuitFailure,
  recordCircuitSuccess,
  resetGatewayPolicyForTests,
} from '@/lib/protocol-stack/gateway-policy'
import { getRoutingLoadAnalytics } from '@/lib/protocol-stack/route-engine'
import { evaluateSloAlerts } from '@/lib/observability-service'

const dbMock = vi.hoisted(() => ({
  modelCallLog: {
    aggregate: vi.fn(),
    findMany: vi.fn(),
  },
  customProvider: { findMany: vi.fn() },
  modelRoute: { findMany: vi.fn() },
  agentRun: { findMany: vi.fn() },
  setting: { findUnique: vi.fn() },
  telemetryExportJob: { count: vi.fn(), groupBy: vi.fn() },
  observabilityTrace: { findMany: vi.fn() },
  telemetrySpan: { findMany: vi.fn() },
  sloAlert: { findFirst: vi.fn(), create: vi.fn() },
}))

const redisMock = vi.hoisted(() => ({
  redisIncrWindow: vi.fn(),
}))

vi.mock('@/lib/redis-store', () => ({
  redisIncrWindow: redisMock.redisIncrWindow,
}))

vi.mock('@/lib/db', () => ({ db: dbMock }))

const endpoint = { providerId: 'provider-a', modelId: 'model-a' }

function callLog(overrides: Record<string, unknown> = {}) {
  return {
    id: 'log-1',
    agentId: 'agent-a',
    providerId: 'provider-a',
    modelName: 'model-a',
    taskType: 'code',
    inputTokens: 100,
    outputTokens: 50,
    costUsd: 0.02,
    latencyMs: 1000,
    success: true,
    errorMessage: '',
    createdAt: new Date('2026-12-18T00:00:00.000Z'),
    ...overrides,
  }
}

describe('gateway policy', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetGatewayPolicyForTests()
    vi.unstubAllEnvs()
    redisMock.redisIncrWindow.mockResolvedValue(null)
    dbMock.modelCallLog.aggregate.mockResolvedValue({
      _sum: { inputTokens: 0, outputTokens: 0, costUsd: 0 },
    })
  })

  it('limits agent requests per minute and resets the window', async () => {
    vi.stubEnv('GATEWAY_AGENT_RPM', '2')
    vi.stubEnv('GATEWAY_AGENT_CONCURRENCY', '10')

    await expect(checkGatewayRequest({ agentId: 'agent-a', now: 1_000 })).resolves.toMatchObject({ allowed: true })
    await expect(checkGatewayRequest({ agentId: 'agent-a', now: 2_000 })).resolves.toMatchObject({ allowed: true })
    const limited = await checkGatewayRequest({
      agentId: 'agent-a',
      now: 3_000,
    })
    expect(limited).toMatchObject({
      allowed: false,
      code: 'GATEWAY_RATE_LIMITED',
      retryAfter: 58,
    })

    const reset = await checkGatewayRequest({
      agentId: 'agent-a',
      now: 61_001,
    })
    expect(reset.allowed).toBe(true)
  })

  it('uses shared Redis counters for multi-instance rate limiting', async () => {
    vi.stubEnv('GATEWAY_AGENT_RPM', '2')
    vi.stubEnv('GATEWAY_GLOBAL_RPM', '100')
    redisMock.redisIncrWindow.mockImplementation(async (key: string) => (
      key.includes('agent:agent-a') ? { count: 3, ttlMs: 30_000 } : { count: 1, ttlMs: 30_000 }
    ))

    const limited = await checkGatewayRequest({ agentId: 'agent-a', now: 10_000 })
    expect(limited).toMatchObject({
      allowed: false,
      code: 'GATEWAY_RATE_LIMITED',
      retryAfter: 30,
    })
    expect(redisMock.redisIncrWindow).toHaveBeenCalledWith('tagent:gateway:rpm:agent:agent-a', 60_000)
  })

  it('bounds concurrent model calls and releases slots exactly once', async () => {
    vi.stubEnv('GATEWAY_AGENT_RPM', '100')
    vi.stubEnv('GATEWAY_AGENT_CONCURRENCY', '1')
    const release = acquireGatewaySlot('agent-a')
    const limited = await checkGatewayRequest({ agentId: 'agent-a' })
    expect(limited.code).toBe('GATEWAY_CONCURRENCY_LIMITED')
    release()
    release()
    await expect(checkGatewayRequest({ agentId: 'agent-a' })).resolves.toMatchObject({ allowed: true })
  })

  it('enforces token and cost budgets and fails open on aggregate errors', async () => {
    vi.stubEnv('GATEWAY_AGENT_DAILY_TOKEN_BUDGET', '1000')
    dbMock.modelCallLog.aggregate.mockResolvedValueOnce({
      _sum: { inputTokens: 700, outputTokens: 200 },
    })
    const tokenLimited = await checkGatewayRequest({
      agentId: 'agent-a',
      estimatedTokens: 200,
    })
    expect(tokenLimited).toMatchObject({
      allowed: false,
      code: 'GATEWAY_TOKEN_BUDGET_EXCEEDED',
    })

    vi.stubEnv('GATEWAY_AGENT_DAILY_TOKEN_BUDGET', '0')
    vi.stubEnv('GATEWAY_DAILY_COST_BUDGET_CNY', '2')
    dbMock.modelCallLog.aggregate.mockResolvedValueOnce({
      _sum: { costUsd: 2.1 },
    })
    const costLimited = await checkGatewayRequest({ agentId: 'agent-a' })
    expect(costLimited).toMatchObject({
      allowed: false,
      code: 'GATEWAY_COST_BUDGET_EXCEEDED',
    })

    dbMock.modelCallLog.aggregate.mockRejectedValueOnce(new Error('db unavailable'))
    await expect(checkGatewayRequest({ agentId: 'agent-a' })).resolves.toMatchObject({ allowed: true })
  })

  it('opens a circuit after consecutive failures and closes it after success', () => {
    vi.stubEnv('GATEWAY_CIRCUIT_FAILURES', '2')
    vi.stubEnv('GATEWAY_CIRCUIT_COOLDOWN_MS', '30000')
    recordCircuitFailure(endpoint, 1_000)
    expect(isCircuitOpen(endpoint, 2_000)).toBe(false)
    recordCircuitFailure(endpoint, 3_000)
    expect(isCircuitOpen(endpoint, 4_000)).toBe(true)
    expect(getCircuitSnapshots(4_000)[0]).toMatchObject({
      state: 'open',
      retryAfter: 29,
    })
    expect(isCircuitOpen(endpoint, 34_001)).toBe(false)

    recordCircuitSuccess(endpoint)
    expect(getCircuitSnapshots()).toHaveLength(0)
  })
})

describe('gateway analytics', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    dbMock.customProvider.findMany.mockResolvedValue([
      { id: 'provider-a', name: 'Provider A', enabled: true, models: '[]' },
    ])
    dbMock.modelRoute.findMany.mockResolvedValue([{ id: 'route-a', enabled: true }])
    dbMock.agentRun.findMany.mockResolvedValue([])
    dbMock.setting.findUnique.mockResolvedValue(null)
  })

  it('aggregates percentiles, tokens, cost, errors, agents and daily trends', async () => {
    const day = new Date()
    dbMock.modelCallLog.findMany.mockResolvedValue([
      callLog({
        latencyMs: 100,
        inputTokens: 100,
        outputTokens: 50,
        costUsd: 0.01,
      }),
      callLog({
        id: 'log-2',
        latencyMs: 200,
        success: false,
        errorMessage: '429 rate limit exceeded',
        createdAt: day,
      }),
      callLog({
        id: 'log-3',
        latencyMs: 900,
        success: false,
        errorMessage: 'request timeout',
        createdAt: day,
      }),
      callLog({
        id: 'log-4',
        latencyMs: 1000,
        inputTokens: 300,
        outputTokens: 100,
        costUsd: 0.03,
        createdAt: day,
      }),
    ])

    const result = await getRoutingLoadAnalytics(14)
    expect(result).toMatchObject({
      totalCalls: 4,
      failedCalls: 2,
      errorRate: 50,
      totalInputTokens: 600,
      totalOutputTokens: 250,
      totalTokens: 850,
      p50LatencyMs: 200,
      p95LatencyMs: 1000,
      p99LatencyMs: 1000,
    })
    expect(result.errorCategories).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ category: 'rate_limit', count: 1 }),
        expect.objectContaining({ category: 'timeout', count: 1 }),
      ]),
    )
    expect(result.byAgent[0]).toMatchObject({
      agentId: 'agent-a',
      calls: 4,
      failed: 2,
    })
    expect(result.daily.reduce((sum: number, item: { calls: number }) => sum + item.calls, 0)).toBe(4)
    expect(result.recentErrors).toHaveLength(2)
  })
})

describe('SLO alert deduplication', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    dbMock.telemetryExportJob.count.mockResolvedValue(0)
    dbMock.telemetrySpan.findMany.mockResolvedValue([])
    dbMock.sloAlert.findFirst.mockResolvedValue(null)
    dbMock.sloAlert.create.mockResolvedValue({})
  })

  it('does not create duplicate open alerts for the same signal and window', async () => {
    const now = Date.now()
    dbMock.observabilityTrace.findMany.mockImplementation(
      async ({ where }: { where: { createdAt: { gte: Date } } }) => {
        const windowMs = now - where.createdAt.gte.getTime()
        if (windowMs <= 5 * 60_000) {
          return [
            {
              status: 'failed',
              duration: 20_000,
              totalTokens: 0,
              totalCost: 0,
            },
            {
              status: 'completed',
              duration: 100,
              totalTokens: 0,
              totalCost: 0,
            },
          ]
        }
        return []
      },
    )
    dbMock.sloAlert.findFirst.mockResolvedValue({ id: 'existing-alert' })

    const windows = await evaluateSloAlerts(now, 0)
    expect(windows).toHaveLength(3)
    expect(dbMock.sloAlert.create).not.toHaveBeenCalled()
    expect(dbMock.sloAlert.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          signal: 'error_rate',
          status: 'open',
        }),
      }),
    )
  })
})
