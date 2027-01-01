import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  findUnique: vi.fn(),
  upsert: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/db', () => ({
  db: { userPreference: { findUnique: mocks.findUnique, upsert: mocks.upsert } },
}))

import { GET, PUT } from '@/app/api/settings/pref/route'

const putRequest = (body: unknown) => new NextRequest('http://localhost/api/settings/pref', {
  method: 'PUT',
  body: JSON.stringify(body),
  headers: { 'Content-Type': 'application/json' },
})

describe('user preference route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    mocks.findUnique.mockResolvedValue(null)
    mocks.upsert.mockResolvedValue({})
  })

  it('rejects reserved keys on GET and PUT', async () => {
    expect((await GET(new NextRequest('http://localhost/api/settings/pref?key=billing.plan'))).status).toBe(400)
    expect((await PUT(putRequest({ key: 'billing.plan', value: 'pro' }))).status).toBe(400)
    expect((await PUT(putRequest({ key: 'onboarding.activation', value: 'completed' }))).status).toBe(400)
    expect(mocks.upsert).not.toHaveBeenCalled()
  })

  it('rejects invalid key characters and oversized values', async () => {
    expect((await PUT(putRequest({ key: 'bad key', value: '1' }))).status).toBe(400)
    expect((await PUT(putRequest({ key: 123, value: '1' }))).status).toBe(400)
    expect((await PUT(putRequest({ key: 'chat.layout', value: 'x'.repeat(20_001) }))).status).toBe(400)
    expect(mocks.upsert).not.toHaveBeenCalled()
  })

  it('stores serialized values under allowed keys', async () => {
    const res = await PUT(putRequest({ key: 'chat.layout', value: { compact: true } }))
    expect(res.status).toBe(200)
    expect(mocks.upsert).toHaveBeenCalledWith({
      where: { userId_key: { userId: 'u1', key: 'chat.layout' } },
      create: { userId: 'u1', key: 'chat.layout', value: '{"compact":true}' },
      update: { value: '{"compact":true}' },
    })
  })
})
