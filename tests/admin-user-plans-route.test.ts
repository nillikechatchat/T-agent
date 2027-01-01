import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  findManyUsers: vi.fn(),
  findManyPreferences: vi.fn(),
  getBillingPlans: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/billing', () => ({
  BILLING_PLAN_PREF_KEY: 'billing.plan',
  getBillingPlans: mocks.getBillingPlans,
}))
vi.mock('@/lib/db', () => ({
  db: {
    user: { findMany: mocks.findManyUsers },
    userPreference: { findMany: mocks.findManyPreferences },
  },
}))

import { GET } from '@/app/api/admin/user-plans/route'

describe('admin user plans route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'admin-1', role: 'admin' })
    mocks.getBillingPlans.mockReturnValue([
      { id: 'free', name: '免费版' },
      { id: 'pro', name: '专业版' },
    ])
    mocks.findManyUsers.mockResolvedValue([{ id: 'u1' }, { id: 'u2' }, { id: 'u3' }])
    mocks.findManyPreferences.mockResolvedValue([
      { userId: 'u1', value: '"pro"' },
      { userId: 'u2', value: '"stale-plan"' },
    ])
  })

  it('普通用户返回 403', async () => {
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    const res = await GET(new NextRequest('http://localhost/api/admin/user-plans'))
    expect(res.status).toBe(403)
    expect(mocks.findManyUsers).not.toHaveBeenCalled()
  })

  it('返回每个用户的有效套餐并回退默认套餐', async () => {
    const res = await GET(new NextRequest('http://localhost/api/admin/user-plans'))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ plans: { u1: 'pro', u2: 'free', u3: 'free' } })
  })
})
