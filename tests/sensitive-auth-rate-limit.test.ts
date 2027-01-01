import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { NextResponse } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  rateLimit: vi.fn(),
  findUnique: vi.fn(),
  update: vi.fn(),
  verifyPassword: vi.fn(),
  hashPassword: vi.fn(),
  revokeOtherSessions: vi.fn(),
  revokeUserSessions: vi.fn(),
  recordAudit: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/rate-limit', () => ({ rateLimit: mocks.rateLimit }))
vi.mock('@/lib/db', () => ({
  db: { user: { findUnique: mocks.findUnique, update: mocks.update } },
}))
vi.mock('@/lib/auth', () => ({
  verifyPassword: mocks.verifyPassword,
  hashPassword: mocks.hashPassword,
  revokeOtherSessions: mocks.revokeOtherSessions,
  revokeUserSessions: mocks.revokeUserSessions,
}))
vi.mock('@/lib/protocol-stack/audit-log', () => ({ recordAudit: mocks.recordAudit }))

import { POST as changePasswordPost } from '@/app/api/auth/change-password/route'
import { POST as disableOtpPost } from '@/app/api/auth/otp/disable/route'

const send = (url: string, body: unknown) =>
  new NextRequest(`http://localhost${url}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })

describe('sensitive auth route rate limiting', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    mocks.rateLimit.mockResolvedValue(null)
    mocks.findUnique.mockResolvedValue({
      id: 'u1',
      username: 'alice',
      passwordHash: 'hash',
      otpEnabled: true,
    })
  })

  it('rate limits change-password before reading user', async () => {
    const limitedResponse = NextResponse.json({ error: '请求过于频繁' }, { status: 429 })
    mocks.rateLimit.mockResolvedValue(limitedResponse)
    const res = await changePasswordPost(send('/api/auth/change-password', {
      currentPassword: 'OldPass123!',
      newPassword: 'NewPass123!',
    }))
    expect(res.status).toBe(429)
    expect(mocks.findUnique).not.toHaveBeenCalled()
  })

  it('rate limits OTP disable before password verification', async () => {
    const limitedResponse = NextResponse.json({ error: '请求过于频繁' }, { status: 429 })
    mocks.rateLimit.mockResolvedValue(limitedResponse)
    const res = await disableOtpPost(send('/api/auth/otp/disable', { password: 'OldPass123!' }))
    expect(res.status).toBe(429)
    expect(mocks.verifyPassword).not.toHaveBeenCalled()
  })
})
