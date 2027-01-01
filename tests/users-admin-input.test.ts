import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { validatePasswordStrength } from '@/lib/password-policy'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
const auth = vi.hoisted(() => ({ hashPassword: vi.fn(), revokeUserSessions: vi.fn() }))
const billing = vi.hoisted(() => ({ getBillingPlans: vi.fn(() => []), getUserPlan: vi.fn(), setUserPlan: vi.fn() }))

vi.mock('@/lib/session-guard', () => sessionGuard)
vi.mock('@/lib/auth', () => auth)
vi.mock('@/lib/billing', () => billing)
vi.mock('@/lib/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/db')>()
  return {
    ...actual,
    db: {
      ...actual.db,
      user: {
        findUnique: vi.fn(), findMany: vi.fn(), create: vi.fn(),
        update: vi.fn(), delete: vi.fn(), count: vi.fn(),
      },
    },
  }
})

import { POST as createUser } from '@/app/api/users/route'
import { PATCH as patchUser } from '@/app/api/users/[id]/route'

const adminSession = { ok: true, userId: 'admin-1', role: 'admin' }

function request(path: string, body: unknown, method = 'POST') {
  return new NextRequest(`http://localhost${path}`, {
    method,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

describe('password policy', () => {
  it('rejects oversized passwords to prevent hashing DoS', () => {
    expect(validatePasswordStrength('a1' + 'x'.repeat(600), 'user')).toBe('密码不能超过 512 位')
  })
  it('accepts normal strong passwords', () => {
    expect(validatePasswordStrength('StrongPass123', 'user')).toBeNull()
  })
})

describe('admin user routes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionGuard.requireSession.mockResolvedValue(adminSession)
  })

  it('rejects invalid usernames on user creation', async () => {
    const res = await createUser(request('/api/users', {
      username: '<script>', password: 'StrongPass123',
    }))
    expect(res.status).toBe(400)
    expect(db.user.create).not.toHaveBeenCalled()
  })

  it('rejects oversized passwords on user creation', async () => {
    const res = await createUser(request('/api/users', {
      username: 'alice', password: 'a1' + 'x'.repeat(600),
    }))
    expect(res.status).toBe(400)
    expect(auth.hashPassword).not.toHaveBeenCalled()
  })

  it('rejects unknown fields and malformed JSON on PATCH', async () => {
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: 'u1', username: 'alice', role: 'user',
    } as never)
    const unknown = await patchUser(request('/api/users/u1', { isAdmin: true }, 'PATCH'), {
      params: Promise.resolve({ id: 'u1' }),
    })
    expect(unknown.status).toBe(400)
    expect(db.user.update).not.toHaveBeenCalled()

    const badJson = await patchUser(request('/api/users/u1', '{oops', 'PATCH'), {
      params: Promise.resolve({ id: 'u1' }),
    })
    expect(badJson.status).toBe(400)
  })
})
