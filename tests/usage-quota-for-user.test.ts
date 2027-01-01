import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  agentRunAggregate: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    user: { findUnique: mocks.userFindUnique },
    agentRun: { aggregate: mocks.agentRunAggregate },
    userPreference: { findUnique: vi.fn().mockResolvedValue(null) },
  },
}))

import { checkUsageQuotaForUser } from '@/lib/usage-quota'

const NOW = new Date('2027-01-02T03:00:00Z')

describe('checkUsageQuotaForUser', () => {
  beforeEach(() => {
    mocks.userFindUnique.mockReset()
    mocks.agentRunAggregate.mockReset()
  })

  it('无归属用户时跳过检查', async () => {
    const result = await checkUsageQuotaForUser(undefined, NOW, {} as NodeJS.ProcessEnv)
    expect(result).toBeNull()
    expect(mocks.userFindUnique).not.toHaveBeenCalled()
  })

  it('用户不存在时跳过检查', async () => {
    mocks.userFindUnique.mockResolvedValue(null)
    const result = await checkUsageQuotaForUser('missing', NOW, {} as NodeJS.ProcessEnv)
    expect(result).toBeNull()
  })

  it('管理员后台任务不受配额限制', async () => {
    mocks.userFindUnique.mockResolvedValue({ id: 'admin', role: 'admin' })
    const result = await checkUsageQuotaForUser('admin', NOW, {
      USAGE_DAILY_TOKEN_LIMIT: '100',
    } as unknown as NodeJS.ProcessEnv)
    expect(result?.ok).toBe(true)
    expect(result?.status.unlimited).toBe(true)
    expect(mocks.agentRunAggregate).not.toHaveBeenCalled()
  })

  it('普通用户后台任务达到上限时拒绝', async () => {
    mocks.userFindUnique.mockResolvedValue({ id: 'u1', role: 'user' })
    mocks.agentRunAggregate.mockResolvedValue({
      _sum: { inputTokens: 80, outputTokens: 20, cost: 0 },
    })
    const result = await checkUsageQuotaForUser('u1', NOW, {
      USAGE_DAILY_TOKEN_LIMIT: '100',
    } as unknown as NodeJS.ProcessEnv)
    expect(result?.ok).toBe(false)
    if (result && !result.ok) {
      expect(result.message).toContain('token 用量已达上限')
    }
  })
})
