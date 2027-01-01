import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  settingFindMany: vi.fn(),
  settingFindUnique: vi.fn(),
  settingCreate: vi.fn(),
  userFindFirst: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    setting: {
      findMany: mocks.settingFindMany,
      findUnique: mocks.settingFindUnique,
      create: mocks.settingCreate,
    },
    user: { findFirst: mocks.userFindFirst },
  },
}))

import { ensureCommercialInvite, findDefaultAdminId } from '@/lib/commercial-setup'

const now = new Date('2027-02-10T12:00:00.000Z')

describe('commercial setup', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.settingFindMany.mockResolvedValue([])
    mocks.settingFindUnique.mockResolvedValue(null)
    mocks.settingCreate.mockResolvedValue(undefined)
  })

  it('creates an invite with a prefilled registration link', async () => {
    const result = await ensureCommercialInvite({ createdBy: 'admin-1', siteUrl: 'https://agent.example.com', now })
    expect(result.created).toBe(true)
    expect(result.inviteCode).toMatch(/^[A-Z0-9]{8}$/)
    expect(result.registrationLink).toBe(`https://agent.example.com/login?mode=register&invite=${result.inviteCode}`)
    expect(mocks.settingCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ category: 'invite' }),
    }))
  })

  it('reuses an existing active invite idempotently', async () => {
    mocks.settingFindMany.mockResolvedValue([{
      key: 'invite:ABCDEF12',
      value: JSON.stringify({
        createdBy: 'admin-1', maxUses: 10, usedCount: 1, expiresAt: null, note: '', createdAt: now.toISOString(),
      }),
    }])
    const result = await ensureCommercialInvite({ createdBy: 'admin-1', siteUrl: 'https://agent.example.com', now })
    expect(result.created).toBe(false)
    expect(result.inviteCode).toBe('ABCDEF12')
    expect(result.registrationLink).toBe('https://agent.example.com/login?mode=register&invite=ABCDEF12')
    expect(mocks.settingCreate).not.toHaveBeenCalled()
  })

  it('finds the earliest admin user', async () => {
    mocks.userFindFirst.mockResolvedValue({ id: 'admin-1' })
    expect(await findDefaultAdminId()).toBe('admin-1')
    expect(mocks.userFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { role: 'admin' },
    }))
  })
})
