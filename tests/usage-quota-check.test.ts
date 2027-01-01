import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  agentRunAggregate: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    agentRun: { aggregate: mocks.agentRunAggregate },
    userPreference: { findUnique: vi.fn().mockResolvedValue(null) },
  },
}))

import { checkUsageQuota } from '@/lib/usage-quota'

const NOW = new Date('2027-01-02T03:00:00Z')

describe('checkUsageQuota', () => {
  beforeEach(() => {
    mocks.agentRunAggregate.mockReset()
  })

  it('默认体验版按 200K/日配额生效', async () => {
    mocks.agentRunAggregate.mockResolvedValue({ _sum: {} })
    const result = await checkUsageQuota('u1', 'user', NOW, {} as NodeJS.ProcessEnv)
    expect(result.ok).toBe(true)
    expect(result.status.enabled).toBe(true)
    expect(result.status.tokensLimit).toBe(200_000)
    expect(result.status.planId).toBe('starter-preview')
  })

  it('管理员不受配额限制', async () => {
    const result = await checkUsageQuota('admin', 'admin', NOW, {
      USAGE_DAILY_TOKEN_LIMIT: '1000',
    } as unknown as NodeJS.ProcessEnv)
    expect(result.ok).toBe(true)
    expect(result.status.unlimited).toBe(true)
    expect(mocks.agentRunAggregate).not.toHaveBeenCalled()
  })

  it('未超限时放行并返回当日用量', async () => {
    mocks.agentRunAggregate.mockResolvedValue({
      _sum: { inputTokens: 200, outputTokens: 100, cost: 0.5 },
    })
    const result = await checkUsageQuota('u1', 'user', NOW, {
      USAGE_DAILY_TOKEN_LIMIT: '1000',
    } as unknown as NodeJS.ProcessEnv)
    expect(result.ok).toBe(true)
    expect(result.status.tokensUsed).toBe(300)
    expect(result.status.tokensLimit).toBe(1000)
    expect(result.status.costUsed).toBe(0.5)
    const where = mocks.agentRunAggregate.mock.calls[0][0].where
    expect(where.agent).toEqual({ createdBy: 'u1' })
    expect(where.createdAt.gte.toISOString()).toBe('2027-01-01T16:00:00.000Z')
    expect(where.createdAt.lt.toISOString()).toBe('2027-01-02T16:00:00.000Z')
  })

  it('token 达到上限时拒绝', async () => {
    mocks.agentRunAggregate.mockResolvedValue({
      _sum: { inputTokens: 800, outputTokens: 200, cost: 0 },
    })
    const result = await checkUsageQuota('u1', 'user', NOW, {
      USAGE_DAILY_TOKEN_LIMIT: '1000',
    } as unknown as NodeJS.ProcessEnv)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.message).toContain('token 用量已达上限')
  })

  it('费用达到上限时拒绝', async () => {
    mocks.agentRunAggregate.mockResolvedValue({
      _sum: { inputTokens: 10, outputTokens: 10, cost: 5 },
    })
    const result = await checkUsageQuota('u1', 'user', NOW, {
      USAGE_DAILY_COST_LIMIT: '5',
    } as unknown as NodeJS.ProcessEnv)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.message).toContain('今日费用已达上限')
  })

  it('聚合为空时按 0 处理', async () => {
    mocks.agentRunAggregate.mockResolvedValue({ _sum: {} })
    const result = await checkUsageQuota('u1', 'user', NOW, {
      USAGE_DAILY_TOKEN_LIMIT: '100',
    } as unknown as NodeJS.ProcessEnv)
    expect(result.ok).toBe(true)
    expect(result.status.tokensUsed).toBe(0)
    expect(result.status.costUsed).toBe(0)
  })

  it('套餐限制优先于全局环境变量', async () => {
    mocks.agentRunAggregate.mockResolvedValue({
      _sum: { inputTokens: 900, outputTokens: 100, cost: 0 },
    })
    const result = await checkUsageQuota('u1', 'user', NOW, {
      BILLING_PLANS: JSON.stringify([
        { id: 'free', name: '免费版', dailyTokenLimit: 1000, dailyCostLimit: 0 },
      ]),
      USAGE_DAILY_TOKEN_LIMIT: '999999',
    } as unknown as NodeJS.ProcessEnv)
    expect(result.ok).toBe(false)
    expect(result.status.planId).toBe('free')
    expect(result.status.tokensLimit).toBe(1000)
  })

  it('月度 token 上限生效', async () => {
    mocks.agentRunAggregate
      .mockResolvedValueOnce({ _sum: { inputTokens: 10, outputTokens: 10, cost: 0 } })
      .mockResolvedValueOnce({ _sum: { inputTokens: 5000, outputTokens: 5000 } })
    const result = await checkUsageQuota('u1', 'user', NOW, {
      BILLING_PLANS: JSON.stringify([
        { id: 'pro', name: '专业版', dailyTokenLimit: 0, dailyCostLimit: 0, monthlyTokenLimit: 10000 },
      ]),
    } as unknown as NodeJS.ProcessEnv)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.message).toContain('本月 token 用量已达上限')
    expect(result.status.monthlyTokensUsed).toBe(10000)
    expect(result.status.monthlyTokenLimit).toBe(10000)
  })
})
