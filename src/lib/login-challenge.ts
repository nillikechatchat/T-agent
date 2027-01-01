// ====================================================
// 登录挑战令牌（Login Challenge）
//
// 背景：启用 OTP 的账号，密码校验通过后需要再走一步二次验证。
// 旧实现里 /api/auth/otp 只接收 userId + otpToken，任何知道 userId 的人
// 都可以直接撞 6 位验证码绕过密码环节（等于把「双因素」降级为「单因素」）。
//
// 方案：密码校验通过后签发一次性、短时效的挑战令牌，
// OTP / 恢复码接口必须同时提交该令牌；验证成功后立即销毁。
//
// 存储：单进程内存 Map（与 loginAttempts、sessionCache 一致的既有做法）。
// 多实例部署需要换成 Redis —— 部署说明见 README「多实例部署」章节。
// ====================================================

import { createHmac, randomBytes, timingSafeEqual } from 'crypto'
import { isEncryptionKeySafe } from '@/lib/crypto'
import { createNamedLogger } from '@/lib/logger'
import { redisDel, redisGetJson, redisSetJson } from '@/lib/redis-store'

const logger = createNamedLogger('login-challenge')

/** 挑战令牌有效期：5 分钟，足够用户切换到验证器 App 输入验证码 */
export const LOGIN_CHALLENGE_TTL_MS = 5 * 60 * 1000

/** 单用户最多同时保留的挑战数（重复登录会顶掉最旧的） */
const MAX_CHALLENGES_PER_USER = 3

/** 全局容量上限，避免未消费令牌无限堆积 */
const MAX_CHALLENGES_TOTAL = 2000

interface ChallengeEntry {
  userId: string
  expiresAt: number
  failures: number
}

/** 单个挑战令牌允许的验证码错误次数（与 OTP 限流叠加，防止单令牌无限撞库） */
export const LOGIN_CHALLENGE_MAX_FAILURES = 5

const globalForChallenge = globalThis as unknown as {
  __tagentLoginChallenges?: Map<string, ChallengeEntry>
}

const challenges = globalForChallenge.__tagentLoginChallenges ?? new Map<string, ChallengeEntry>()
if (process.env.NODE_ENV !== 'production') {
  globalForChallenge.__tagentLoginChallenges = challenges
}

/**
 * 令牌绑定签名：把 userId 与过期时间纳入 HMAC，
 * 防止令牌被篡改后用于其他账号（内存 Map 被清空后令牌自然失效，签名只是纵深防御）。
 */
function signChallenge(userId: string, expiresAt: number): string {
  const configured = process.env.ENCRYPTION_KEY || ''
  const secret = isEncryptionKeySafe(configured)
    ? configured
    : process.env.NODE_ENV === 'production'
      ? 't-agent-login-challenge-production-key'
      : 't-agent-login-challenge-dev-secret'
  return createHmac('sha256', secret).update(`${userId}:${expiresAt}`).digest('base64url')
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  try {
    return timingSafeEqual(Buffer.from(a), Buffer.from(b))
  } catch {
    return false
  }
}

function evict(now: number): void {
  for (const [token, entry] of challenges) {
    if (entry.expiresAt <= now) challenges.delete(token)
  }
  while (challenges.size >= MAX_CHALLENGES_TOTAL) {
    const oldest = challenges.keys().next().value
    if (!oldest) break
    challenges.delete(oldest)
  }
}

/**
 * 为已完成密码校验的用户签发一次性挑战令牌。
 * @returns 令牌字符串（需原样回传给 /api/auth/otp 或 /api/auth/otp/recover）
 */
export async function issueLoginChallenge(userId: string): Promise<string> {
  const now = Date.now()
  evict(now)

  // 同一用户重复发起登录：只保留最近 MAX_CHALLENGES_PER_USER 个
  const mine = [...challenges.entries()].filter(([, entry]) => entry.userId === userId)
  if (mine.length >= MAX_CHALLENGES_PER_USER) {
    mine.sort((a, b) => a[1].expiresAt - b[1].expiresAt)
    for (const [token] of mine.slice(0, mine.length - MAX_CHALLENGES_PER_USER + 1)) {
      challenges.delete(token)
    }
  }

  const nonce = randomBytes(24).toString('base64url')
  const expiresAt = now + LOGIN_CHALLENGE_TTL_MS
  const token = `${nonce}.${expiresAt}.${signChallenge(userId, expiresAt)}`
  challenges.set(token, { userId, expiresAt, failures: 0 })
  await redisSetJson(`tagent:challenge:${token}`, { userId, expiresAt, failures: 0 }, LOGIN_CHALLENGE_TTL_MS).catch(() => false)
  return token
}

/**
 * 校验挑战令牌但不销毁（用于验证码提交前的预检）。
 * 验证码输错时令牌仍然有效，避免用户每输错一次就要重输密码；
 * 错误次数由 recordChallengeFailure 单独累计，超过上限即作废。
 * @returns 校验通过返回 userId，否则返回 null
 */
export async function verifyLoginChallenge(
  token: string | undefined | null,
  expectedUserId: string
): Promise<string | null> {
  if (!token || typeof token !== 'string') return null
  const now = Date.now()
  let entry = challenges.get(token)
  if (!entry) {
    const shared = await redisGetJson<ChallengeEntry>(`tagent:challenge:${token}`).catch(() => null)
    if (shared) {
      entry = shared
      challenges.set(token, shared)
    }
  }
  if (!entry) return null
  if (entry.expiresAt <= now) {
    challenges.delete(token)
    return null
  }
  if (entry.failures >= LOGIN_CHALLENGE_MAX_FAILURES) {
    challenges.delete(token)
    return null
  }
  if (entry.userId !== expectedUserId) return null

  const parts = token.split('.')
  if (parts.length !== 3) return null
  if (!safeEqual(parts[2], signChallenge(entry.userId, entry.expiresAt))) {
    logger.warn('登录挑战令牌签名不匹配', { userId: expectedUserId })
    challenges.delete(token)
    return null
  }
  return entry.userId
}

/**
 * 记录一次验证码错误。达到上限即销毁令牌，强制重新走密码环节。
 * @returns 该令牌剩余可用次数
 */
export async function recordChallengeFailure(token: string | undefined | null): Promise<number> {
  if (!token) return 0
  let entry = challenges.get(token)
  if (!entry) {
    const shared = await redisGetJson<ChallengeEntry>(`tagent:challenge:${token}`).catch(() => null)
    if (shared) {
      entry = shared
      challenges.set(token, shared)
    }
  }
  if (!entry) return 0
  entry.failures += 1
  const remaining = Math.max(0, LOGIN_CHALLENGE_MAX_FAILURES - entry.failures)
  if (remaining === 0) {
    challenges.delete(token)
    await redisDel(`tagent:challenge:${token}`).catch(() => false)
  } else {
    await redisSetJson(`tagent:challenge:${token}`, entry, Math.max(1000, entry.expiresAt - Date.now())).catch(() => false)
  }
  return remaining
}

/**
 * 消费挑战令牌（登录成功时调用，一次性）。
 * @returns 校验通过返回 userId，否则返回 null
 */
export async function consumeLoginChallenge(
  token: string | undefined | null,
  expectedUserId: string
): Promise<string | null> {
  const userId = await verifyLoginChallenge(token, expectedUserId)
  if (!userId || !token) return null
  challenges.delete(token)
  await redisDel(`tagent:challenge:${token}`).catch(() => false)
  return userId
}

/** 测试用：清空所有挑战令牌 */
export function resetLoginChallenges(): void {
  challenges.clear()
}
