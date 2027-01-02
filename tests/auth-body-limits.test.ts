import { describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/session-guard', () => ({
  requireSession: vi.fn().mockResolvedValue({
    ok: true,
    userId: 'user-1',
    username: 'alice',
    role: 'admin',
  }),
}))
vi.mock('@/lib/rate-limit', () => ({
  rateLimit: vi.fn().mockResolvedValue(null),
}))
vi.mock('@/lib/db', () => ({
  db: {
    user: {
      findUnique: vi.fn().mockResolvedValue({
        id: 'user-1',
        username: 'alice',
        passwordHash: 'hash',
        otpEnabled: true,
        otpSecret: 'SECRET',
        otpRecoveryCodes: '[]',
        status: 'active',
      }),
    },
  },
}))
vi.mock('@/lib/auth', () => ({
  hashPassword: vi.fn(),
  verifyPassword: vi.fn().mockResolvedValue(true),
  revokeOtherSessions: vi.fn(),
  revokeUserSessions: vi.fn(),
  verifyOTP: vi.fn().mockReturnValue(false),
  generateRecoveryCodes: vi.fn(),
  hashRecoveryCodes: vi.fn(),
  verifyRecoveryCode: vi.fn(),
  removeRecoveryCodeByIndex: vi.fn(),
  createSession: vi.fn(),
}))
vi.mock('@/lib/protocol-stack/audit-log', () => ({ recordAudit: vi.fn() }))
vi.mock('@/lib/login-challenge', () => ({
  consumeLoginChallenge: vi.fn(),
  recordChallengeFailure: vi.fn().mockResolvedValue(3),
  verifyLoginChallenge: vi.fn().mockResolvedValue(false),
}))

import { POST as changePasswordPost } from '@/app/api/auth/change-password/route'
import { POST as otpPost } from '@/app/api/auth/otp/route'
import { POST as otpDisablePost } from '@/app/api/auth/otp/disable/route'
import { POST as otpEnablePost } from '@/app/api/auth/otp/enable/route'
import { POST as otpRecoverPost } from '@/app/api/auth/otp/recover/route'

function request(path: string, body: unknown) {
  return new NextRequest(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

describe('auth route request body limits', () => {
  it('rejects malformed and oversized JSON before authentication side effects', async () => {
    const routes: Array<[string, (req: NextRequest) => Promise<Response>]> = [
      ['/api/auth/change-password', changePasswordPost],
      ['/api/auth/otp', otpPost],
      ['/api/auth/otp/disable', otpDisablePost],
      ['/api/auth/otp/enable', otpEnablePost],
      ['/api/auth/otp/recover', otpRecoverPost],
    ]
    for (const [path, handler] of routes) {
      const malformed = await handler(
        new NextRequest(`http://localhost${path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: '{',
        }),
      )
      expect(malformed.status).toBe(400)

      const oversized = await handler(
        request(path, { currentPassword: 'x', newPassword: 'y', text: 'a'.repeat(3 * 1024 * 1024) }),
      )
      expect(oversized.status).toBe(413)
    }
  })
})
