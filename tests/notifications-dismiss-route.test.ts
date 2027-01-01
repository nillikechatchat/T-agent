import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  getDismissedNotifications: vi.fn(),
  settingUpsert: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/notifications', () => ({
  getDismissedNotifications: mocks.getDismissedNotifications,
  notificationDismissedKey: vi.fn((userId: string) => `notification:dismissed:${userId}`),
}))
vi.mock('@/lib/db', () => ({
  db: { setting: { upsert: mocks.settingUpsert } },
}))

import { POST, DELETE } from '@/app/api/notifications/dismiss/route'

function request(method: 'POST' | 'DELETE', bodyOrQuery: unknown) {
  if (method === 'DELETE') {
    return new NextRequest(`http://localhost/api/notifications/dismiss?id=${encodeURIComponent(String(bodyOrQuery))}`, { method })
  }
  return new NextRequest('http://localhost/api/notifications/dismiss', {
    method,
    body: JSON.stringify(bodyOrQuery),
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('notification dismiss validation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    mocks.getDismissedNotifications.mockResolvedValue([])
    mocks.settingUpsert.mockResolvedValue({})
  })

  it('rejects non-string and oversized ids on POST', async () => {
    expect((await POST(request('POST', { id: 123 }))).status).toBe(400)
    expect((await POST(request('POST', { id: 'x'.repeat(201) }))).status).toBe(400)
    expect(mocks.settingUpsert).not.toHaveBeenCalled()
  })

  it('persists valid dismissal ids', async () => {
    const res = await POST(request('POST', { id: 'task-1' }))
    expect(res.status).toBe(200)
    expect(mocks.settingUpsert).toHaveBeenCalledWith(expect.objectContaining({
      update: expect.objectContaining({ value: '["task-1"]' }),
    }))
  })

  it('validates DELETE id length and restores dismissal', async () => {
    expect((await DELETE(request('DELETE', 'x'.repeat(201)))).status).toBe(400)
    mocks.getDismissedNotifications.mockResolvedValue(['task-1'])
    const res = await DELETE(request('DELETE', 'task-1'))
    expect(res.status).toBe(200)
    expect(mocks.settingUpsert).toHaveBeenCalledWith(expect.objectContaining({
      update: expect.objectContaining({ value: '[]' }),
    }))
  })
})
