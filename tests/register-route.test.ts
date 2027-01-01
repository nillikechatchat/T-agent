import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  readJsonBody: vi.fn(),
  consumeInviteCode: vi.fn(),
  findUser: vi.fn(),
  createUser: vi.fn(),
  hashPassword: vi.fn(),
  createSession: vi.fn(),
  generateCsrfToken: vi.fn(),
  setCsrfCookie: vi.fn(),
  setSessionCookie: vi.fn(),
  recordAudit: vi.fn(),
  rateLimit: vi.fn(),
  getDefaultBillingPlan: vi.fn(),
  setUserPlan: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: { user: { findUnique: mocks.findUser, create: mocks.createUser } },
}))
vi.mock('@/lib/auth', () => ({
  hashPassword: mocks.hashPassword,
  createSession: mocks.createSession,
}))
vi.mock('@/lib/csrf', () => ({
  generateCsrfToken: mocks.generateCsrfToken,
  setCsrfCookie: mocks.setCsrfCookie,
}))
vi.mock('@/lib/cookie-utils', () => ({ setSessionCookie: mocks.setSessionCookie }))
vi.mock('@/lib/client-ip', () => ({ resolveClientIp: () => '127.0.0.1' }))
vi.mock('@/lib/protocol-stack/audit-log', () => ({ recordAudit: mocks.recordAudit }))
vi.mock('@/lib/invites', () => ({ consumeInviteCode: mocks.consumeInviteCode }))
vi.mock('@/lib/rate-limit', () => ({ rateLimit: mocks.rateLimit }))
vi.mock('@/lib/json-body', () => ({ readJsonBody: mocks.readJsonBody }))
vi.mock('@/lib/billing', () => ({
  getDefaultBillingPlan: mocks.getDefaultBillingPlan,
  setUserPlan: mocks.setUserPlan,
}))

import { GET, POST } from '@/app/api/auth/register/route'

function postRequest() {
  return new NextRequest('http://localhost/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('self registration', () => {
  const originalEnv = process.env
  beforeEach(() => {
    vi.clearAllMocks()
    process.env = { ...originalEnv, ALLOW_SELF_REGISTRATION: 'true' }
    mocks.rateLimit.mockReturnValue(null)
    mocks.findUser.mockResolvedValue(null)
    mocks.hashPassword.mockResolvedValue('hash')
    mocks.createUser.mockResolvedValue({ id: 'u1', username: 'alice', role: 'user' })
    mocks.createSession.mockResolvedValue('token')
    mocks.generateCsrfToken.mockReturnValue('csrf')
    mocks.consumeInviteCode.mockResolvedValue({ ok: true, record: { usedCount: 1 } })
    mocks.recordAudit.mockResolvedValue(undefined)
    mocks.getDefaultBillingPlan.mockReturnValue({ id: 'free', name: '免费版' })
    mocks.setUserPlan.mockResolvedValue(undefined)
  })

  it('未开启自助注册时 GET 返回 enabled=false 且 POST 403', async () => {
    process.env = { ...originalEnv, ALLOW_SELF_REGISTRATION: 'false' }
    const getRes = await GET()
    expect((await getRes.json()).enabled).toBe(false)
    const res = await POST(postRequest())
    expect(res.status).toBe(403)
  })

  it('GET 返回是否需要邀请码', async () => {
    process.env = { ...originalEnv, ALLOW_SELF_REGISTRATION: 'true', REGISTRATION_REQUIRE_INVITE: 'true' }
    const data = await (await GET()).json()
    expect(data).toEqual({ enabled: true, requiresInvite: true })
  })

  it('缺少邀请码返回 400', async () => {
    mocks.readJsonBody.mockResolvedValue({
      ok: true,
      body: { username: 'alice', password: 'pass1234' },
    })
    const res = await POST(postRequest())
    expect(res.status).toBe(400)
    expect(mocks.consumeInviteCode).not.toHaveBeenCalled()
  })

  it('邀请码无效返回 400', async () => {
    mocks.readJsonBody.mockResolvedValue({
      ok: true,
      body: { username: 'alice', password: 'pass1234', inviteCode: 'BADCODE1' },
    })
    mocks.consumeInviteCode.mockResolvedValue({ ok: false, reason: '邀请码不存在' })
    const res = await POST(postRequest())
    expect(res.status).toBe(400)
    expect(mocks.createUser).not.toHaveBeenCalled()
  })

  it('密码强度不足返回 400', async () => {
    mocks.readJsonBody.mockResolvedValue({
      ok: true,
      body: { username: 'alice', password: 'short', inviteCode: 'ABCD2345' },
    })
    const res = await POST(postRequest())
    expect(res.status).toBe(400)
    expect(mocks.consumeInviteCode).not.toHaveBeenCalled()
  })

  it('注册成功创建会话并写审计', async () => {
    mocks.readJsonBody.mockResolvedValue({
      ok: true,
      body: { username: 'alice', password: 'pass1234', inviteCode: 'ABCD2345' },
    })
    const res = await POST(postRequest())
    expect(res.status).toBe(200)
    const data = await res.json()
    expect(data.ok).toBe(true)
    expect(data.user.role).toBe('user')
    expect(mocks.consumeInviteCode).toHaveBeenCalledWith('ABCD2345')
    expect(mocks.recordAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'user.create',
      details: expect.objectContaining({ source: 'self-register' }),
    }))
    expect(mocks.setUserPlan).toHaveBeenCalledWith('u1', 'free')
  })

  it('未配置套餐时注册写入体验版套餐', async () => {
    mocks.getDefaultBillingPlan.mockReturnValue(null)
    mocks.readJsonBody.mockResolvedValue({
      ok: true,
      body: { username: 'bob', password: 'pass1234', inviteCode: 'ABCD2345' },
    })
    const res = await POST(postRequest())
    expect(res.status).toBe(200)
    expect(mocks.setUserPlan).toHaveBeenCalledWith('u1', 'starter-preview')
  })
})
