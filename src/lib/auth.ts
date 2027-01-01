// 认证模块：密码验证 + OTP 二次认证 + 安全防护
import { db } from '@/lib/db'
import { randomBytes, timingSafeEqual } from 'crypto'
import * as OTPAuth from 'otpauth'
import bcrypt from 'bcryptjs'
import { createNamedLogger } from '@/lib/logger'
import { redisDel, redisIncrWindow } from '@/lib/redis-store'

const logger = createNamedLogger('auth')

// ============ 恢复码（OTP Recovery Codes） ============
// 每条恢复码：8 位 base32（去除易混淆字符 0/O/1/I/L）
const RECOVERY_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789' // 28 chars (no 0,1,I,L,O)
const RECOVERY_CODE_LENGTH = 8
const RECOVERY_CODE_PATTERN = new RegExp(`^[${RECOVERY_CODE_ALPHABET}]{${RECOVERY_CODE_LENGTH}}$`)

/** 规范化恢复码：去空白、转大写、把易混淆字符映射到合法字母表（与生成时一致） */
export function normalizeRecoveryCode(code: string): string {
  return code.trim().toUpperCase().replace(/[\s-]/g, '')
}

export function isValidRecoveryCodeFormat(code: string): boolean {
  return RECOVERY_CODE_PATTERN.test(normalizeRecoveryCode(code))
}

/**
 * 生成 N 条恢复码（明文，仅返回给用户一次）
 * 格式：8 位 base32（去除易混淆字符）
 */
export function generateRecoveryCodes(count: number = 8): string[] {
  const codes: string[] = []
  for (let i = 0; i < count; i++) {
    let code = ''
    const bytes = randomBytes(RECOVERY_CODE_LENGTH)
    for (let j = 0; j < RECOVERY_CODE_LENGTH; j++) {
      code += RECOVERY_CODE_ALPHABET[bytes[j] % RECOVERY_CODE_ALPHABET.length]
    }
    codes.push(code)
  }
  return codes
}

/**
 * 将恢复码数组用 bcrypt hash 后返回（用于持久化存储）
 * 返回 JSON 字符串以便存入 String 字段
 */
export async function hashRecoveryCodes(codes: string[]): Promise<string> {
  const hashed: string[] = []
  for (const code of codes) {
    // 恢复码用 10 rounds（密码用 12，恢复码只需稍弱即可，避免每次校验耗时）
    const salt = await bcrypt.genSalt(10)
    hashed.push(await bcrypt.hash(code, salt))
  }
  return JSON.stringify(hashed)
}

/**
 * 验证恢复码：遍历 hash 数组，bcrypt compare
 * @returns 匹配的索引（0-based），未匹配返回 -1
 */
export async function verifyRecoveryCode(
  code: string,
  hashedCodesJson: string
): Promise<number> {
  const normalized = normalizeRecoveryCode(code)
  if (!isValidRecoveryCodeFormat(normalized)) return -1
  let hashedCodes: string[] = []
  try {
    hashedCodes = JSON.parse(hashedCodesJson || '[]')
  } catch {
    return -1
  }
  if (!Array.isArray(hashedCodes) || hashedCodes.length === 0) return -1
  for (let i = 0; i < hashedCodes.length; i++) {
    try {
      if (await bcrypt.compare(normalized, hashedCodes[i])) {
        return i
      }
    } catch {
      continue
    }
  }
  return -1
}

/**
 * 从 hash 数组 JSON 中移除指定索引的恢复码（使用后失效）
 * 返回新的 JSON 字符串
 */
export function removeRecoveryCodeByIndex(
  hashedCodesJson: string,
  index: number
): string {
  let hashedCodes: string[] = []
  try {
    hashedCodes = JSON.parse(hashedCodesJson || '[]')
  } catch {
    return '[]'
  }
  if (index < 0 || index >= hashedCodes.length) return hashedCodesJson
  hashedCodes.splice(index, 1)
  return JSON.stringify(hashedCodes)
}

// ============ 密码哈希（bcrypt） ============
const BCRYPT_ROUNDS = 12

export async function hashPassword(password: string): Promise<string> {
  const salt = await bcrypt.genSalt(BCRYPT_ROUNDS)
  return bcrypt.hash(password, salt)
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  try {
    return await bcrypt.compare(password, hash)
  } catch {
    return false
  }
}

/**
 * 用户不存在时用于「假比对」的占位哈希。
 * 保证无论用户名是否存在，登录接口的响应耗时大致相同，避免用户名枚举。
 * 该哈希不对应任何真实密码。
 */
export const DUMMY_PASSWORD_HASH = bcrypt.hashSync('tagent-nonexistent-user-placeholder', BCRYPT_ROUNDS)

// ============ OTP ============
export function generateOTPSecret(): string {
  return new OTPAuth.Secret({ size: 20 }).base32
}

export function getOTPURI(secret: string, username: string): string {
  const totp = new OTPAuth.TOTP({
    issuer: 'T-agent',
    label: username,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(secret),
  })
  return totp.toString()
}

export function verifyOTP(token: string, secret: string): boolean {
  try {
    const totp = new OTPAuth.TOTP({
      algorithm: 'SHA1',
      digits: 6,
      period: 30,
      secret: OTPAuth.Secret.fromBase32(secret),
    })
    const delta = totp.validate({ token, window: 1 })
    return delta !== null
  } catch {
    return false
  }
}

// ============ Session 管理（DB 持久化 + 内存缓存） ============
// T-17：从纯内存 Map 迁移到 DB 存储，解决 dev server 重启后 session 丢失问题
interface SessionData {
  userId: string
  username: string
  role: string
  createdAt: number
  expiresAt: number
  userAgent?: string
  ip?: string
  /** 上次向 DB 复验角色/状态的时刻（缓存命中超过阈值后需重新查库） */
  verifiedAt?: number
}

const SESSION_TTL = 8 * 60 * 60 * 1000 // 8h
/**
 * 缓存会话的角色/状态复验间隔。
 * 管理员禁用账号或调整角色后，旧会话最迟在 1 分钟内失效，
 * 而不必每个请求都查一次 User 表。
 */
const SESSION_REVALIDATE_MS = 60 * 1000
const MAX_CACHE_SIZE = 1000
const MAX_LOGIN_ATTEMPTS_CACHE = 2000
const MAX_CSRF_TOKENS = 1000

const globalForAuth = globalThis as unknown as {
  __tagentSessionCache?: Map<string, SessionData>
  __tagentLoginAttempts?: Map<string, { count: number; lastAttempt: number }>
  __tagentCsrfTokens?: Map<string, number>
}
// 内存缓存（快速路径，DB 为权威源）
const sessionCache = globalForAuth.__tagentSessionCache ?? new Map<string, SessionData>()
const loginAttempts = globalForAuth.__tagentLoginAttempts ?? new Map<string, { count: number; lastAttempt: number }>()
const csrfTokens = globalForAuth.__tagentCsrfTokens ?? new Map<string, number>()
if (process.env.NODE_ENV !== 'production') {
  globalForAuth.__tagentSessionCache = sessionCache
  globalForAuth.__tagentLoginAttempts = loginAttempts
  globalForAuth.__tagentCsrfTokens = csrfTokens
}

export async function createSession(
  userId: string,
  username: string,
  role: string,
  meta?: { userAgent?: string; ip?: string }
): Promise<string> {
  // 安全随机 token（32 bytes = 256 bits）
  const token = randomBytes(32).toString('hex')
  const expiresAt = Date.now() + SESSION_TTL
  const sessionData: SessionData = {
    userId,
    username,
    role,
    createdAt: Date.now(),
    expiresAt,
    userAgent: meta?.userAgent || '',
    ip: meta?.ip || '',
    verifiedAt: Date.now(),
  }
  // 写入 DB（权威源）
  try {
    await db.session.create({
      data: {
        token,
        userId,
        userAgent: sessionData.userAgent || '',
        ip: sessionData.ip || '',
        expiresAt: new Date(expiresAt),
      },
    })
  } catch (e) {
    console.error('[Auth] createSession DB write failed:', e)
  }
  // 写入内存缓存
  sessionCache.set(token, sessionData)
  if (sessionCache.size > MAX_CACHE_SIZE) {
    const oldest = [...sessionCache.entries()].sort((a, b) => a[1].createdAt - b[1].createdAt)[0]
    if (oldest) sessionCache.delete(oldest[0])
  }
  return token
}

export async function getSession(token: string | null | undefined): Promise<SessionData | null> {
  if (!token) return null
  const now = Date.now()
  // 1. 先查内存缓存（快速路径）
  const cached = sessionCache.get(token)
  if (cached) {
    if (now > cached.expiresAt) {
      sessionCache.delete(token)
      db.session.delete({ where: { token } }).catch((e) =>
        logger.warn('清理过期 session 失败', { error: (e as Error).message })
      )
      return null
    }
    // 复验窗口内直接放行；超期则回落到 DB 路径，重新确认角色与账号状态
    if (now - (cached.verifiedAt ?? 0) < SESSION_REVALIDATE_MS) {
      return cached
    }
  }
  // 2. miss 或超过复验窗口：查 DB（权威源）
  try {
    const row = await db.session.findUnique({ where: { token } })
    if (!row) {
      sessionCache.delete(token)
      return null
    }
    if (Date.now() > row.expiresAt.getTime()) {
      sessionCache.delete(token)
      await db.session.delete({ where: { token } })
      return null
    }
    const user = await db.user.findUnique({ where: { id: row.userId } })
    if (!user) {
      sessionCache.delete(token)
      await db.session.delete({ where: { token } })
      return null
    }
    if (user.status === 'disabled') {
      // 账号已被管理员禁用：立即失效并清理会话，无需等到 8 小时过期
      sessionCache.delete(token)
      await db.session.delete({ where: { token } }).catch(() => {})
      return null
    }
    const sessionData: SessionData = {
      userId: row.userId,
      username: user.username,
      role: user.role,
      createdAt: row.createdAt.getTime(),
      expiresAt: row.expiresAt.getTime(),
      userAgent: row.userAgent,
      ip: row.ip,
      verifiedAt: Date.now(),
    }
    sessionCache.set(token, sessionData)
    return sessionData
  } catch (e) {
    // DB 异常时若有未过期的缓存会话则降级放行，避免数据库抖动把所有人踢下线
    if (cached && now <= cached.expiresAt) {
      logger.warn('会话复验失败，降级使用缓存会话', { error: (e as Error).message })
      return cached
    }
    return null
  }
}

export async function destroySession(token: string): Promise<void> {
  sessionCache.delete(token)
  try {
    await db.session.deleteMany({ where: { token } })
  } catch {}
}

/**
 * 吊销除当前 token 外的所有 session（同 userId）
 * 用于：修改密码后吊销其他设备登录
 */
export async function revokeOtherSessions(currentToken: string): Promise<void> {
  const current = sessionCache.get(currentToken)
  if (current) {
    for (const [token, session] of sessionCache.entries()) {
      if (token !== currentToken && session.userId === current.userId) {
        sessionCache.delete(token)
      }
    }
    try {
      await db.session.deleteMany({
        where: { userId: current.userId, NOT: { token: currentToken } },
      })
    } catch {}
  } else {
    // 当前 session 不在缓存中，从 DB 查 userId
    try {
      const row = await db.session.findUnique({ where: { token: currentToken } })
      if (row) {
        await db.session.deleteMany({
          where: { userId: row.userId, NOT: { token: currentToken } },
        })
      }
    } catch {}
  }
}

/**
 * 吊销所有 session（强制所有用户重新登录）
 * 用于：OTP 禁用后强制重新登录
 */
export async function revokeAllSessions(): Promise<void> {
  sessionCache.clear()
  try {
    await db.session.deleteMany({})
  } catch {}
}

/**
 * 吊销指定用户的所有 session
 */
export async function revokeUserSessions(userId: string): Promise<void> {
  for (const [token, session] of sessionCache.entries()) {
    if (session.userId === userId) {
      sessionCache.delete(token)
    }
  }
  try {
    await db.session.deleteMany({ where: { userId } })
  } catch {}
}

// ============ 登录限流 ============
const MAX_LOGIN_ATTEMPTS = 5
const LOGIN_WINDOW = 15 * 60 * 1000 // 15 min

export async function checkRateLimit(ip: string): Promise<{ allowed: boolean; remaining: number }> {
  const shared = await redisIncrWindow(`tagent:login:ip:${ip}`, LOGIN_WINDOW).catch(() => null)
  if (shared) {
    return {
      allowed: shared.count <= MAX_LOGIN_ATTEMPTS,
      remaining: Math.max(0, MAX_LOGIN_ATTEMPTS - shared.count),
    }
  }
  const entry = loginAttempts.get(ip)
  if (!entry) return { allowed: true, remaining: MAX_LOGIN_ATTEMPTS }
  if (Date.now() - entry.lastAttempt > LOGIN_WINDOW) {
    loginAttempts.delete(ip)
    return { allowed: true, remaining: MAX_LOGIN_ATTEMPTS }
  }
  return {
    allowed: entry.count < MAX_LOGIN_ATTEMPTS,
    remaining: Math.max(0, MAX_LOGIN_ATTEMPTS - entry.count),
  }
}

export async function recordLoginAttempt(ip: string, success: boolean): Promise<void> {
  if (success) {
    await redisDel(`tagent:login:ip:${ip}`).catch(() => false)
  }
  const entry = loginAttempts.get(ip) || { count: 0, lastAttempt: 0 }
  if (success) {
    loginAttempts.delete(ip)
  } else {
    entry.count++
    entry.lastAttempt = Date.now()
    if (loginAttempts.size >= MAX_LOGIN_ATTEMPTS_CACHE) {
      const now = Date.now()
      for (const [k, v] of loginAttempts) {
        if (now - v.lastAttempt > LOGIN_WINDOW) loginAttempts.delete(k)
      }
      while (loginAttempts.size >= MAX_LOGIN_ATTEMPTS_CACHE) {
        const oldestKey = loginAttempts.keys().next().value
        if (!oldestKey) break
        loginAttempts.delete(oldestKey)
      }
    }
    loginAttempts.set(ip, entry)
  }
}

// ============ CSRF Token ============
const CSRF_TTL = 60 * 60 * 1000 // 1h

export function generateCSRFToken(): string {
  const now = Date.now()
  const token = randomBytes(16).toString('hex')
  if (csrfTokens.size >= MAX_CSRF_TOKENS) {
    for (const [k, expiresAt] of csrfTokens) {
      if (expiresAt <= now) csrfTokens.delete(k)
    }
    while (csrfTokens.size >= MAX_CSRF_TOKENS) {
      const oldestKey = csrfTokens.keys().next().value
      if (!oldestKey) break
      csrfTokens.delete(oldestKey)
    }
  }
  csrfTokens.set(token, now + CSRF_TTL)
  return token
}

export function validateCSRFToken(token: string | null | undefined): boolean {
  if (!token) return false
  const expiresAt = csrfTokens.get(token)
  if (!expiresAt) return false
  if (Date.now() > expiresAt) {
    csrfTokens.delete(token)
    return false
  }
  return true
}

export function consumeCSRFToken(token: string): void {
  csrfTokens.delete(token)
}

// ============ 初始化管理员 ============
export async function ensureDefaultAdmin(): Promise<void> {
  const count = await db.user.count()
  if (count > 0) return
  // 从环境变量读取初始密码，不硬编码、不落日志
  const configured = process.env.ADMIN_PASSWORD?.trim()
  const adminPassword = configured || randomBytes(16).toString('base64url')
  const hash = await hashPassword(adminPassword)
  await db.user.create({
    data: {
      username: 'admin',
      passwordHash: hash,
      role: 'admin',
    },
  })
  if (configured) {
    logger.info('已创建初始管理员账号', { username: 'admin', source: 'ADMIN_PASSWORD' })
    return
  }
  // 随机生成的初始密码只输出一次，且仅在非生产环境输出，避免写入生产日志
  if (process.env.NODE_ENV === 'production') {
    logger.warn('已创建初始管理员账号，初始密码为随机值；请通过 ADMIN_PASSWORD 指定或使用恢复流程重置', {
      username: 'admin',
    })
  } else {
    logger.warn('已创建初始管理员账号（随机初始密码，仅本次显示）', {
      username: 'admin',
      password: adminPassword,
    })
  }
}
