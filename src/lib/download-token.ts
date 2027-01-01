// ====================================================
// 一次性下载令牌（HMAC-SHA256 + 过期时间 + 消费记录）
// 用于签发的账号数据导出下载，不暴露 session cookie 给下载链接。
// ====================================================

import { createHmac, timingSafeEqual } from 'crypto'
import { isEncryptionKeySafe } from '@/lib/crypto'

export const DOWNLOAD_TOKEN_TTL_MS = 5 * 60 * 1000

const globalForDownloadTokens = globalThis as unknown as {
  __tagentConsumedDownloadTokens?: Map<string, number>
}
const consumedTokens = globalForDownloadTokens.__tagentConsumedDownloadTokens ?? new Map<string, number>()
if (process.env.NODE_ENV !== 'production') {
  globalForDownloadTokens.__tagentConsumedDownloadTokens = consumedTokens
}

function pruneConsumedTokens(now: number) {
  for (const [token, expiresAt] of consumedTokens) {
    if (expiresAt <= now) consumedTokens.delete(token)
  }
}

function getDownloadSecret(): string {
  const secret = process.env.ENCRYPTION_KEY || ''
  if (isEncryptionKeySafe(secret)) return secret
  if (process.env.NODE_ENV === 'production') {
    throw new Error('[Security] 生产环境必须设置安全的 ENCRYPTION_KEY 才能签发下载链接')
  }
  return 't-agent-download-dev-key'
}

export function signDownloadToken(purpose: string, subject: string, now = Date.now()): string {
  const expiresAt = now + DOWNLOAD_TOKEN_TTL_MS
  const payload = `${purpose}:${subject}:${expiresAt}`
  const signature = createHmac('sha256', getDownloadSecret()).update(payload).digest('hex')
  return Buffer.from(`${payload}:${signature}`).toString('base64url')
}

export function verifyDownloadToken(
  purpose: string,
  token: string,
  now = Date.now()
): string | null {
  try {
    pruneConsumedTokens(now)
    if (consumedTokens.has(token)) return null
    const raw = Buffer.from(token, 'base64url').toString('utf8')
    const parts = raw.split(':')
    if (parts.length !== 4) return null
    const [tokenPurpose, subject, expiresRaw, signature] = parts
    if (tokenPurpose !== purpose || !subject) return null
    const expiresAt = Number(expiresRaw)
    if (!Number.isFinite(expiresAt) || expiresAt <= now) return null
    const expected = createHmac('sha256', getDownloadSecret())
      .update(`${tokenPurpose}:${subject}:${expiresRaw}`)
      .digest('hex')
    const left = Buffer.from(signature, 'hex')
    const right = Buffer.from(expected, 'hex')
    if (left.length !== right.length || !timingSafeEqual(left, right)) return null
    consumedTokens.set(token, expiresAt)
    return subject
  } catch {
    return null
  }
}
