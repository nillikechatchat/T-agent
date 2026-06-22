// 认证模块：密码验证 + OTP 二次认证
import { db } from '@/lib/db'
import { createHmac, timingSafeEqual } from 'crypto'
import * as OTPAuth from 'otpauth'

// 密码哈希（HMAC-SHA256）
const SECRET = process.env.ENCRYPTION_KEY || 't-agent-default-key'

export function hashPassword(password: string): string {
  return createHmac('sha256', SECRET).update(password).digest('hex')
}

export function verifyPassword(password: string, hash: string): boolean {
  const computed = hashPassword(password)
  try {
    return timingSafeEqual(Buffer.from(computed), Buffer.from(hash))
  } catch {
    return false
  }
}

// OTP 生成与验证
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

// Session 管理（内存 token）
interface Session {
  userId: string
  username: string
  createdAt: number
  expiresAt: number
}

const sessions = new Map<string, Session>()
const SESSION_TTL = 24 * 60 * 60 * 1000

export function createSession(userId: string, username: string): string {
  const token = `sess_${Date.now()}_${Math.random().toString(36).slice(2, 16)}`
  sessions.set(token, { userId, username, createdAt: Date.now(), expiresAt: Date.now() + SESSION_TTL })
  return token
}

export function getSession(token: string | null | undefined): Session | null {
  if (!token) return null
  const session = sessions.get(token)
  if (!session) return null
  if (Date.now() > session.expiresAt) { sessions.delete(token); return null }
  return session
}

export function destroySession(token: string): void {
  sessions.delete(token)
}

// 初始化默认管理员
export async function ensureDefaultAdmin(): Promise<void> {
  const count = await db.user.count()
  if (count > 0) return
  await db.user.create({
    data: {
      username: 'admin',
      passwordHash: hashPassword('admin123'),
      role: 'admin',
    },
  })
  console.log('[Auth] Default admin created: admin / admin123')
}
