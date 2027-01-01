import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const authMocks = vi.hoisted(() => ({
  verifyPassword: vi.fn(),
  createSession: vi.fn(),
  getSession: vi.fn(),
  ensureDefaultAdmin: vi.fn(),
  checkRateLimit: vi.fn(),
  recordLoginAttempt: vi.fn(),
  verifyOTP: vi.fn(),
  verifyRecoveryCode: vi.fn(),
  removeRecoveryCodeByIndex: vi.fn(),
  generateRecoveryCodes: vi.fn(() => ['ABCDEFGH']),
  hashRecoveryCodes: vi.fn(async () => '["hashed"]'),
}))

const dbMocks = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  userUpdate: vi.fn(),
  auditLogCreate: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({
  verifyPassword: authMocks.verifyPassword,
  createSession: authMocks.createSession,
  getSession: authMocks.getSession,
  ensureDefaultAdmin: authMocks.ensureDefaultAdmin,
  checkRateLimit: authMocks.checkRateLimit,
  recordLoginAttempt: authMocks.recordLoginAttempt,
  verifyOTP: authMocks.verifyOTP,
  verifyRecoveryCode: authMocks.verifyRecoveryCode,
  removeRecoveryCodeByIndex: authMocks.removeRecoveryCodeByIndex,
  generateRecoveryCodes: authMocks.generateRecoveryCodes,
  hashRecoveryCodes: authMocks.hashRecoveryCodes,
  DUMMY_PASSWORD_HASH: 'dummy-hash',
}))

vi.mock('@/lib/db', () => ({
  db: {
    user: { findUnique: dbMocks.userFindUnique, update: dbMocks.userUpdate },
    auditLog: { create: dbMocks.auditLogCreate },
  },
}))

import { POST as loginPost } from '@/app/api/auth/login/route'
import { POST as otpPost } from '@/app/api/auth/otp/route'
import { POST as otpEnablePost } from '@/app/api/auth/otp/enable/route'
import { POST as recoverPost } from '@/app/api/auth/otp/recover/route'
import {
  consumeLoginChallenge,
  issueLoginChallenge,
  LOGIN_CHALLENGE_MAX_FAILURES,
  recordChallengeFailure,
  resetLoginChallenges,
  verifyLoginChallenge,
} from '@/lib/login-challenge'
import { isReadOnlyViolation } from '@/lib/rbac'

function request(path: string, body: unknown) {
  return new NextRequest(`http://localhost${path}`, {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  })
}

const activeUser = {
  id: 'user-1',
  username: 'alice',
  passwordHash: 'hash',
  role: 'user',
  status: 'active',
  otpEnabled: false,
  otpSecret: '',
  otpRecoveryCodes: '[]',
}

describe('登录挑战令牌', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetLoginChallenges()
    authMocks.ensureDefaultAdmin.mockResolvedValue(undefined)
    authMocks.checkRateLimit.mockResolvedValue({ allowed: true, remaining: 5 })
    authMocks.createSession.mockResolvedValue('session-token')
    dbMocks.auditLogCreate.mockResolvedValue({})
    dbMocks.userUpdate.mockResolvedValue({})
  })

  it('签发的令牌只能被对应用户使用，且消费后失效', async () => {
    const token = await issueLoginChallenge('user-1')
    expect(await verifyLoginChallenge(token, 'user-1')).toBe('user-1')
    expect(await verifyLoginChallenge(token, 'user-2')).toBeNull()
    expect(await consumeLoginChallenge(token, 'user-1')).toBe('user-1')
    expect(await verifyLoginChallenge(token, 'user-1')).toBeNull()
  })

  it('伪造或篡改的令牌一律无效', async () => {
    const token = await issueLoginChallenge('user-1')
    const [nonce, expiresAt] = token.split('.')
    expect(await verifyLoginChallenge(`${nonce}.${expiresAt}.forged-signature`, 'user-1')).toBeNull()
    expect(await verifyLoginChallenge('not-a-token', 'user-1')).toBeNull()
    expect(await verifyLoginChallenge(undefined, 'user-1')).toBeNull()
  })

  it('错误次数达到上限后令牌作废', async () => {
    const token = await issueLoginChallenge('user-1')
    for (let i = 0; i < LOGIN_CHALLENGE_MAX_FAILURES; i++) {
      expect(await verifyLoginChallenge(token, 'user-1')).toBe('user-1')
      await recordChallengeFailure(token)
    }
    expect(await verifyLoginChallenge(token, 'user-1')).toBeNull()
  })

  it('同一用户重复登录时顶掉最旧的令牌', async () => {
    const oldest = await issueLoginChallenge('user-1')
    await issueLoginChallenge('user-1')
    await issueLoginChallenge('user-1')
    await issueLoginChallenge('user-1')
    expect(await verifyLoginChallenge(oldest, 'user-1')).toBeNull()
  })
})

describe('登录安全：禁用账号与 OTP 绑定密码环节', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetLoginChallenges()
    authMocks.ensureDefaultAdmin.mockResolvedValue(undefined)
    authMocks.checkRateLimit.mockResolvedValue({ allowed: true, remaining: 5 })
    authMocks.createSession.mockResolvedValue('session-token')
    authMocks.verifyPassword.mockResolvedValue(true)
    dbMocks.auditLogCreate.mockResolvedValue({})
    dbMocks.userUpdate.mockResolvedValue({})
  })

  it('禁用账号即使密码正确也拒绝登录', async () => {
    dbMocks.userFindUnique.mockResolvedValue({ ...activeUser, status: 'disabled' })

    const res = await loginPost(request('/api/auth/login', { username: 'alice', password: 'correct' }))

    expect(res.status).toBe(403)
    expect(authMocks.createSession).not.toHaveBeenCalled()
    expect(authMocks.recordLoginAttempt).toHaveBeenCalledWith(expect.anything(), false)
  })

  it('启用 OTP 的账号在密码通过后签发挑战令牌', async () => {
    dbMocks.userFindUnique.mockResolvedValue({ ...activeUser, otpEnabled: true, otpSecret: 'secret' })

    const res = await loginPost(request('/api/auth/login', { username: 'alice', password: 'correct' }))
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.requireOTP).toBe(true)
    expect(typeof body.challengeToken).toBe('string')
    expect(authMocks.createSession).not.toHaveBeenCalled()
  })

  it('登录成功后记录最后登录时间（用户管理页「最后登录」列依赖该字段）', async () => {
    dbMocks.userFindUnique.mockResolvedValue({ ...activeUser })

    const res = await loginPost(request('/api/auth/login', { username: 'alice', password: 'correct' }))

    expect(res.status).toBe(200)
    expect(dbMocks.userUpdate).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'user-1' },
      data: expect.objectContaining({ lastLoginAt: expect.any(Date) }),
    }))
  })

  it('记录最后登录时间失败不阻断登录', async () => {
    dbMocks.userFindUnique.mockResolvedValue({ ...activeUser })
    dbMocks.userUpdate.mockRejectedValue(new Error('db down'))

    const res = await loginPost(request('/api/auth/login', { username: 'alice', password: 'correct' }))

    expect(res.status).toBe(200)
    expect(authMocks.createSession).toHaveBeenCalledOnce()
  })

  it('没有挑战令牌时 OTP 接口直接拒绝（不能绕过密码）', async () => {
    dbMocks.userFindUnique.mockResolvedValue({ ...activeUser, otpEnabled: true, otpSecret: 'secret' })
    authMocks.verifyOTP.mockReturnValue(true)

    const res = await otpPost(request('/api/auth/otp', { userId: 'user-1', otpToken: '123456' }))
    const body = await res.json()

    expect(res.status).toBe(401)
    expect(body.code).toBe('CHALLENGE_INVALID')
    expect(authMocks.verifyOTP).not.toHaveBeenCalled()
    expect(authMocks.createSession).not.toHaveBeenCalled()
  })

  it('拒绝非 6 位数字的 OTP 验证码', async () => {
    const res = await otpPost(request('/api/auth/otp', {
      userId: 'user-1', otpToken: 'not-a-code', challengeToken: 'whatever',
    }))
    expect(res.status).toBe(400)
    expect(authMocks.verifyOTP).not.toHaveBeenCalled()
  })

  it('启用 OTP 时拒绝非法密钥并规范化合法密钥', async () => {
    authMocks.getSession.mockResolvedValue({ userId: 'user-1', username: 'alice', role: 'admin', expiresAt: Date.now() + 60_000 })
    dbMocks.userFindUnique.mockResolvedValue({ ...activeUser, otpEnabled: false })
    authMocks.verifyOTP.mockReturnValue(true)

    const bad = await otpEnablePost(request('/api/auth/otp/enable', {
      secret: 'not-base32!', token: '123456',
    }))
    expect(bad.status).toBe(400)
    expect(authMocks.verifyOTP).not.toHaveBeenCalled()

    const validSecret = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'
    const ok = await otpEnablePost(request('/api/auth/otp/enable', {
      secret: `  ${validSecret.toLowerCase()} `, token: ' 123456 ',
    }))
    expect(ok.status).toBe(200)
    expect(authMocks.verifyOTP).toHaveBeenCalledWith('123456', validSecret)
    expect(dbMocks.userUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ otpSecret: validSecret }),
    }))
  })

  it('持有有效挑战令牌且验证码正确时登录成功并消费令牌', async () => {
    dbMocks.userFindUnique.mockResolvedValue({ ...activeUser, otpEnabled: true, otpSecret: 'secret' })
    authMocks.verifyOTP.mockReturnValue(true)
    const challengeToken = await issueLoginChallenge('user-1')

    const res = await otpPost(request('/api/auth/otp', {
      userId: 'user-1', otpToken: '123456', challengeToken,
    }))

    expect(res.status).toBe(200)
    expect(authMocks.createSession).toHaveBeenCalledOnce()
    // 令牌一次性：再次使用必须失效
    const replay = await otpPost(request('/api/auth/otp', {
      userId: 'user-1', otpToken: '123456', challengeToken,
    }))
    expect(replay.status).toBe(401)
  })

  it('验证码错误时令牌仍然有效，但错误次数累计', async () => {
    dbMocks.userFindUnique.mockResolvedValue({ ...activeUser, otpEnabled: true, otpSecret: 'secret' })
    authMocks.verifyOTP.mockReturnValue(false)
    const challengeToken = await issueLoginChallenge('user-1')

    const first = await otpPost(request('/api/auth/otp', {
      userId: 'user-1', otpToken: '000000', challengeToken,
    }))
    expect(first.status).toBe(401)
    expect((await first.json()).error).toContain('剩余 4 次')

    // 令牌未被销毁，用户可以直接重试
    expect(await verifyLoginChallenge(challengeToken, 'user-1')).toBe('user-1')
  })

  it('恢复码登录同样要求挑战令牌', async () => {
    dbMocks.userFindUnique.mockResolvedValue({
      ...activeUser, otpEnabled: true, otpSecret: 'secret', otpRecoveryCodes: '["h1"]',
    })
    authMocks.verifyRecoveryCode.mockResolvedValue(0)

    const res = await recoverPost(request('/api/auth/otp/recover', {
      userId: 'user-1', recoveryCode: 'ABCD2345',
    }))

    expect(res.status).toBe(401)
    expect((await res.json()).code).toBe('CHALLENGE_INVALID')
    expect(authMocks.verifyRecoveryCode).not.toHaveBeenCalled()
  })

  it('禁用账号不能通过恢复码登录', async () => {
    dbMocks.userFindUnique.mockResolvedValue({
      ...activeUser, status: 'disabled', otpEnabled: true, otpSecret: 'secret', otpRecoveryCodes: '["h1"]',
    })
    authMocks.verifyRecoveryCode.mockResolvedValue(0)
    const challengeToken = await issueLoginChallenge('user-1')

    const res = await recoverPost(request('/api/auth/otp/recover', {
      userId: 'user-1', recoveryCode: 'ABCD2345', challengeToken,
    }))

    expect(res.status).toBe(403)
    expect(authMocks.createSession).not.toHaveBeenCalled()
  })
})

describe('viewer 只读角色执行', () => {
  it('拦截 viewer 的所有业务写操作', () => {
    expect(isReadOnlyViolation('viewer', 'POST', '/api/agents')).toBe(true)
    expect(isReadOnlyViolation('viewer', 'PUT', '/api/settings')).toBe(true)
    expect(isReadOnlyViolation('viewer', 'PATCH', '/api/agents/a1')).toBe(true)
    expect(isReadOnlyViolation('viewer', 'DELETE', '/api/conversations/c1')).toBe(true)
  })

  it('放行 viewer 的读操作', () => {
    expect(isReadOnlyViolation('viewer', 'GET', '/api/agents')).toBe(false)
    expect(isReadOnlyViolation('viewer', 'HEAD', '/api/agents')).toBe(false)
  })

  it('放行 viewer 的账号自助写操作', () => {
    expect(isReadOnlyViolation('viewer', 'POST', '/api/auth/logout')).toBe(false)
    expect(isReadOnlyViolation('viewer', 'POST', '/api/auth/change-password')).toBe(false)
    expect(isReadOnlyViolation('viewer', 'POST', '/api/auth/otp/setup')).toBe(false)
    expect(isReadOnlyViolation('viewer', 'POST', '/api/auth/otp/enable')).toBe(false)
    expect(isReadOnlyViolation('viewer', 'POST', '/api/auth/otp/disable')).toBe(false)
  })

  it('不影响 admin 与普通用户', () => {
    expect(isReadOnlyViolation('admin', 'POST', '/api/agents')).toBe(false)
    expect(isReadOnlyViolation('user', 'DELETE', '/api/conversations/c1')).toBe(false)
    expect(isReadOnlyViolation(undefined, 'POST', '/api/agents')).toBe(false)
  })
})
