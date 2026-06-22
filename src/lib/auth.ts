// 认证模块：密码验证 + OTP 二次认证 + 安全防护
import { db } from '@/lib/db'
import { randomBytes, timingSafeEqual } from 'crypto'
import * as OTPAuth from 'otpauth'
import bcrypt from 'bcryptjs'

// ============ 恢复码（OTP Recovery Codes） ============
// 每条恢复码：8 位 base32（去除易混淆字符 0/O/1/I/L）
const RECOVERY_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789' // 28 chars (no 0,1,I,L,O)
const RECOVERY_CODE_LENGTH = 8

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
  let hashedCodes: string[] = []
  try {
    hashedCodes = JSON.parse(hashedCodesJson || '[]')
  } catch {
    return -1
  }
  if (!Array.isArray(hashedCodes) || hashedCodes.length === 0) return -1
  for (let i = 0; i < hashedCodes.length; i++) {
    try {
      if (await bcrypt.compare(code, hashedCodes[i])) {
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

// ============ Session 管理（安全 token） ============
interface Session {
  userId: string
  username: string
  role: string
  createdAt: number
  expiresAt: number
  userAgent?: string
  ip?: string
}

const sessions = new Map<string, Session>()
const SESSION_TTL = 8 * 60 * 60 * 1000 // 8h
const MAX_SESSIONS = 1000

// 登录限流
const loginAttempts = new Map<string, { count: number; lastAttempt: number }>()
const MAX_LOGIN_ATTEMPTS = 5
const LOGIN_WINDOW = 15 * 60 * 1000 // 15 min

export function checkRateLimit(ip: string): { allowed: boolean; remaining: number } {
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

export function recordLoginAttempt(ip: string, success: boolean): void {
  const entry = loginAttempts.get(ip) || { count: 0, lastAttempt: 0 }
  if (success) {
    loginAttempts.delete(ip)
  } else {
    entry.count++
    entry.lastAttempt = Date.now()
    loginAttempts.set(ip, entry)
  }
}

export function createSession(
  userId: string,
  username: string,
  role: string,
  meta?: { userAgent?: string; ip?: string }
): string {
  // 安全随机 token（32 bytes = 256 bits）
  const token = randomBytes(32).toString('hex')
  sessions.set(token, {
    userId,
    username,
    role,
    createdAt: Date.now(),
    expiresAt: Date.now() + SESSION_TTL,
    userAgent: meta?.userAgent || '',
    ip: meta?.ip || '',
  })
  // 限制内存中的 session 数量
  if (sessions.size > MAX_SESSIONS) {
    const oldest = [...sessions.entries()].sort((a, b) => a[1].createdAt - b[1].createdAt)[0]
    if (oldest) sessions.delete(oldest[0])
  }
  return token
}

export function getSession(token: string | null | undefined): Session | null {
  if (!token) return null
  const session = sessions.get(token)
  if (!session) return null
  if (Date.now() > session.expiresAt) {
    sessions.delete(token)
    return null
  }
  return session
}

export function destroySession(token: string): void {
  sessions.delete(token)
}

/**
 * 吊销除当前 token 外的所有 session（同 userId）
 * 用于：修改密码后吊销其他设备登录
 */
export function revokeOtherSessions(currentToken: string): void {
  const current = sessions.get(currentToken)
  if (!current) return
  for (const [token, session] of sessions.entries()) {
    if (token === currentToken) continue
    if (session.userId === current.userId) {
      sessions.delete(token)
    }
  }
}

/**
 * 吊销所有 session（强制所有用户重新登录）
 * 用于：OTP 禁用后强制重新登录
 */
export function revokeAllSessions(): void {
  sessions.clear()
}

/**
 * 吊销指定用户的所有 session
 */
export function revokeUserSessions(userId: string): void {
  for (const [token, session] of sessions.entries()) {
    if (session.userId === userId) {
      sessions.delete(token)
    }
  }
}

// ============ CSRF Token ============
const csrfTokens = new Set<string>()
const CSRF_TTL = 60 * 60 * 1000 // 1h

export function generateCSRFToken(): string {
  const token = randomBytes(16).toString('hex')
  csrfTokens.add(token)
  // 清理过期 token
  if (csrfTokens.size > 500) {
    csrfTokens.clear() // 简单清理
  }
  return token
}

export function validateCSRFToken(token: string | null | undefined): boolean {
  if (!token) return false
  return csrfTokens.has(token)
}

export function consumeCSRFToken(token: string): void {
  csrfTokens.delete(token)
}

// ============ 初始化管理员 ============
export async function ensureDefaultAdmin(): Promise<void> {
  const count = await db.user.count()
  if (count > 0) return
  // 从环境变量读取初始密码，不硬编码
  const adminPassword = process.env.ADMIN_PASSWORD || randomBytes(12).toString('hex')
  const hash = await hashPassword(adminPassword)
  await db.user.create({
    data: {
      username: 'admin',
      passwordHash: hash,
      role: 'admin',
    },
  })
  console.log(`[Auth] Admin created: admin / ${adminPassword}`)
  if (!process.env.ADMIN_PASSWORD) {
    console.log('[Auth] ⚠️ 请尽快修改默认密码！设置 ADMIN_PASSWORD 环境变量可自定义初始密码。')
  }
}
