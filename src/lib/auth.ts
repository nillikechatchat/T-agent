// 认证模块：密码验证 + OTP 二次认证 + 安全防护
import { db } from '@/lib/db'
import { randomBytes, timingSafeEqual } from 'crypto'
import * as OTPAuth from 'otpauth'
import bcrypt from 'bcryptjs'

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

export function createSession(userId: string, username: string, role: string): string {
  // 安全随机 token（32 bytes = 256 bits）
  const token = randomBytes(32).toString('hex')
  sessions.set(token, { userId, username, role, createdAt: Date.now(), expiresAt: Date.now() + SESSION_TTL })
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
