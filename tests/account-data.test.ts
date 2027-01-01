import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  userCount: vi.fn(),
  userDelete: vi.fn(),
  userPreferenceFindMany: vi.fn(),
  agentFindMany: vi.fn(),
  conversationFindMany: vi.fn(),
  taskFindMany: vi.fn(),
  personalGoalFindMany: vi.fn(),
  personalInboxItemFindMany: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    user: { findUnique: mocks.userFindUnique, count: mocks.userCount, delete: mocks.userDelete },
    userPreference: { findMany: mocks.userPreferenceFindMany },
    agent: { findMany: mocks.agentFindMany },
    conversation: { findMany: mocks.conversationFindMany },
    task: { findMany: mocks.taskFindMany },
    personalGoal: { findMany: mocks.personalGoalFindMany },
    personalInboxItem: { findMany: mocks.personalInboxItemFindMany },
  },
}))

import { deleteOwnAccount, exportAccountData } from '@/lib/account-data'

describe('account data', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.userFindUnique.mockResolvedValue({
      id: 'u1', username: 'alice', email: 'a@example.com', role: 'user', status: 'active',
      createdAt: new Date('2027-01-01T00:00:00.000Z'),
    })
    mocks.userPreferenceFindMany.mockResolvedValue([{ key: 'billing.plan', value: 'pro' }])
    mocks.agentFindMany.mockResolvedValue([{ id: 'agent-1', name: 'Nova', type: 'personal', description: '' }])
    mocks.conversationFindMany.mockResolvedValue([])
    mocks.taskFindMany.mockResolvedValue([])
    mocks.personalGoalFindMany.mockResolvedValue([])
    mocks.personalInboxItemFindMany.mockResolvedValue([])
  })

  it('exports user business data with counts', async () => {
    const data = await exportAccountData('u1')
    expect(data?.account.username).toBe('alice')
    expect(data?.counts).toEqual({
      preferences: 1, agents: 1, conversations: 0, tasks: 0, personalGoals: 0, personalInbox: 0,
    })
    expect(JSON.stringify(data)).not.toContain('passwordHash')
    expect(JSON.stringify(data)).not.toContain('otpSecret')
  })

  it('returns null when the user does not exist', async () => {
    mocks.userFindUnique.mockResolvedValue(null)
    await expect(exportAccountData('missing')).resolves.toBeNull()
  })

  it('deletes a normal account', async () => {
    mocks.userDelete.mockResolvedValue({})
    await expect(deleteOwnAccount('u1')).resolves.toEqual({ ok: true })
    expect(mocks.userDelete).toHaveBeenCalledWith({ where: { id: 'u1' } })
  })

  it('protects the last admin account', async () => {
    mocks.userFindUnique.mockResolvedValue({ id: 'admin-1', role: 'admin' })
    mocks.userCount.mockResolvedValue(1)
    await expect(deleteOwnAccount('admin-1')).resolves.toEqual({ ok: false, code: 'LAST_ADMIN' })
    expect(mocks.userDelete).not.toHaveBeenCalled()
  })

  it('allows deleting an admin when another admin exists', async () => {
    mocks.userFindUnique.mockResolvedValue({ id: 'admin-1', role: 'admin' })
    mocks.userCount.mockResolvedValue(2)
    mocks.userDelete.mockResolvedValue({})
    await expect(deleteOwnAccount('admin-1')).resolves.toEqual({ ok: true })
  })
})
