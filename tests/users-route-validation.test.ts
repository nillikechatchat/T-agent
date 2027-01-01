import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  recordAudit: vi.fn(),
  hashPassword: vi.fn(),
  revokeUserSessions: vi.fn(),
  getUserPlan: vi.fn(),
  setUserPlan: vi.fn(),
  userFindUnique: vi.fn(),
  userCreate: vi.fn(),
  userUpdate: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({
  requireSession: mocks.requireSession,
}))
vi.mock('@/lib/protocol-stack/audit-log', () => ({
  recordAudit: mocks.recordAudit,
}))
vi.mock('@/lib/client-ip', () => ({
  resolveClientIp: vi.fn(() => '127.0.0.1'),
}))
vi.mock('@/lib/auth', () => ({
  hashPassword: mocks.hashPassword,
  revokeUserSessions: mocks.revokeUserSessions,
}))
vi.mock('@/lib/billing', () => ({
  getBillingPlans: vi.fn(() => [{ id: 'free', name: '免费版' }, { id: 'pro', name: '专业版' }]),
  getUserPlan: mocks.getUserPlan,
  setUserPlan: mocks.setUserPlan,
}))
vi.mock('@/lib/db', () => ({
  db: {
    user: {
      findUnique: mocks.userFindUnique,
      create: mocks.userCreate,
      update: mocks.userUpdate,
    },
  },
}))

import { POST as createUser } from '@/app/api/users/route'
import { PATCH as updateUser } from '@/app/api/users/[id]/route'

function request(method: string, body: unknown, path = 'http://localhost/api/users/u1') {
  return new NextRequest(path, { method, body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } })
}

const targetUser = {
  id: 'u1',
  username: 'alice',
  email: '',
  passwordHash: 'hash',
  role: 'user',
  status: 'active',
  otpEnabled: false,
  otpEnabledAt: null,
  lastPasswordChangeAt: null,
  lastLoginAt: null,
  matrixUserId: '',
  matrixHomeserver: '',
  createdAt: new Date('2027-01-01T00:00:00.000Z'),
  updatedAt: new Date('2027-01-01T00:00:00.000Z'),
}

describe('users route input validation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'admin-1', role: 'admin', username: 'admin' })
    mocks.recordAudit.mockResolvedValue(undefined)
    mocks.hashPassword.mockResolvedValue('hashed')
    mocks.getUserPlan.mockResolvedValue(null)
    mocks.userFindUnique.mockResolvedValue(null)
  })

  it('rejects non-string optional fields when creating a user', async () => {
    for (const bad of [
      { username: 'bob', password: 'password', email: { address: 'x' } },
      { username: 'bob', password: 'password', role: 123 },
    ]) {
      const res = await createUser(request('POST', bad, 'http://localhost/api/users'))
      expect(res.status).toBe(400)
    }
    expect(mocks.userCreate).not.toHaveBeenCalled()
  })

  it('rejects non-string email and password when updating a user', async () => {
    mocks.userFindUnique.mockResolvedValue(targetUser)
    for (const bad of [
      { email: 42 },
      { password: { raw: 'password' } },
    ]) {
      const res = await updateUser(request('PATCH', bad), { params: Promise.resolve({ id: 'u1' }) })
      expect(res.status).toBe(400)
    }
    expect(mocks.hashPassword).not.toHaveBeenCalled()
    expect(mocks.userUpdate).not.toHaveBeenCalled()
  })
})
