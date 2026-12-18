import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  agentFindMany: vi.fn(),
  agentRunFindMany: vi.fn(),
  pricingFindUnique: vi.fn(),
  requireSession: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    agent: { findMany: mocks.agentFindMany },
    agentRun: { findMany: mocks.agentRunFindMany },
    modelPricing: { findUnique: mocks.pricingFindUnique },
    customProvider: { findUnique: vi.fn() },
  },
}))

vi.mock('@/lib/session-guard', () => ({
  requireSession: mocks.requireSession,
}))

import { GET } from '@/app/api/analytics/cost/route'
import { resetModelPricingCacheForTests } from '@/lib/models'

function request(): Parameters<typeof GET>[0] {
  return {
    headers: new Headers({ 'x-tagent-request-start': String(Date.now()) }),
    nextUrl: new URL('http://localhost/api/analytics/cost'),
  } as Parameters<typeof GET>[0]
}

describe('cost analytics pricing aggregation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetModelPricingCacheForTests()
    mocks.requireSession.mockResolvedValue({
      ok: true,
      userId: 'admin-1',
      username: 'admin',
      role: 'admin',
    })
    mocks.agentFindMany.mockResolvedValue([])
    mocks.pricingFindUnique.mockImplementation(async ({ where }: { where: { modelKey: string } }) => ({
      modelKey: where.modelKey,
      enabled: true,
      inputPrice: 2,
      outputPrice: 8,
      currency: 'CNY',
    }))
    const createdAt = new Date()
    mocks.agentRunFindMany.mockResolvedValue([
      { model: 'model-a', tokensUsed: 1000, inputTokens: 500, outputTokens: 500, cost: 0, status: 'done', createdAt, duration: 10 },
      { model: 'model-a', tokensUsed: 2000, inputTokens: 1000, outputTokens: 1000, cost: 0, status: 'done', createdAt, duration: 20 },
    ])
  })

  it('loads each model price once and preserves totals across model and daily aggregation', async () => {
    const response = await GET(request())
    expect(response.status).toBe(200)
    const body = await response.json()

    expect(mocks.pricingFindUnique).toHaveBeenCalledTimes(1)
    expect(body.costByModel[0]).toMatchObject({
      model: 'model-a',
      runs: 2,
      inputTokens: 1500,
      outputTokens: 1500,
      cost: 0.015,
    })
    expect(body.totalInputTokens).toBe(1500)
    expect(body.totalOutputTokens).toBe(1500)
    expect(body.dailyCost.reduce((sum: number, day: { cost: number }) => sum + day.cost, 0)).toBeCloseTo(body.totalCost, 3)
  })
})
