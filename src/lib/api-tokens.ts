// ====================================================
// 个人 API Token：供外部脚本 / 自动化以 Bearer 方式调用平台 API。
// 仅存 SHA-256 摘要到 Setting(category='api-token')，明文只在创建时返回一次。
// 不修改 Prisma schema。
// ====================================================

import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { db } from '@/lib/db'

export const API_TOKEN_PREFIX = 'tagt_'
export const API_TOKEN_CATEGORY = 'api-token'
export const API_TOKEN_KEY_PREFIX = 'api-token:'
export const API_TOKEN_MAX_PER_USER = 10
export const API_TOKEN_MAX_NAME_LENGTH = 60
export const API_TOKEN_MAX_EXPIRES_DAYS = 365

export type ApiTokenScope = 'read' | 'write'

export interface ApiTokenRecord {
  id: string
  userId: string
  name: string
  prefix: string
  scopes: ApiTokenScope[]
  createdAt: string
  lastUsedAt: string | null
  expiresAt: string | null
}

export interface ApiTokenView {
  id: string
  name: string
  prefix: string
  scopes: ApiTokenScope[]
  createdAt: string
  lastUsedAt: string | null
  expiresAt: string | null
  expired: boolean
}

export interface CreateApiTokenInput {
  name?: string
  scopes?: unknown
  expiresInDays?: number | null
}

export interface VerifiedApiToken {
  userId: string
  username: string
  role: string
  tokenId: string
  scopes: ApiTokenScope[]
  settingKey: string
}

export function hashApiToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex')
}

export function apiTokenSettingKey(token: string): string {
  return `${API_TOKEN_KEY_PREFIX}${hashApiToken(token)}`
}

export function normalizeApiTokenScopes(value: unknown): ApiTokenScope[] {
  if (!Array.isArray(value)) return ['read', 'write']
  const scopes: ApiTokenScope[] = []
  for (const item of value) {
    if (item === 'read' || item === 'write') {
      if (!scopes.includes(item)) scopes.push(item)
    }
  }
  if (scopes.length === 0) return ['read']
  if (scopes.includes('write') && !scopes.includes('read')) scopes.unshift('read')
  return scopes
}

export function isApiTokenExpired(record: Pick<ApiTokenRecord, 'expiresAt'>, now: Date = new Date()): boolean {
  if (!record.expiresAt) return false
  const expires = new Date(record.expiresAt).getTime()
  return Number.isFinite(expires) && now.getTime() > expires
}

function parseRecord(raw: string | null | undefined): ApiTokenRecord | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<ApiTokenRecord>
    if (!parsed || typeof parsed !== 'object') return null
    if (typeof parsed.id !== 'string' || typeof parsed.userId !== 'string') return null
    if (typeof parsed.name !== 'string' || typeof parsed.prefix !== 'string') return null
    return {
      id: parsed.id,
      userId: parsed.userId,
      name: parsed.name,
      prefix: parsed.prefix,
      scopes: normalizeApiTokenScopes(parsed.scopes),
      createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : new Date(0).toISOString(),
      lastUsedAt: typeof parsed.lastUsedAt === 'string' ? parsed.lastUsedAt : null,
      expiresAt: typeof parsed.expiresAt === 'string' ? parsed.expiresAt : null,
    }
  } catch {
    return null
  }
}

function toView(record: ApiTokenRecord, now: Date = new Date()): ApiTokenView {
  return {
    id: record.id,
    name: record.name,
    prefix: record.prefix,
    scopes: record.scopes,
    createdAt: record.createdAt,
    lastUsedAt: record.lastUsedAt,
    expiresAt: record.expiresAt,
    expired: isApiTokenExpired(record, now),
  }
}

async function listRecords(userId: string): Promise<Array<{ key: string; record: ApiTokenRecord }>> {
  const rows = await db.setting.findMany({ where: { category: API_TOKEN_CATEGORY } })
  if (!Array.isArray(rows)) return []
  const result: Array<{ key: string; record: ApiTokenRecord }> = []
  for (const row of rows) {
    const record = parseRecord(row.value)
    if (!record || record.userId !== userId) continue
    result.push({ key: row.key, record })
  }
  return result.sort((left, right) => new Date(right.record.createdAt).getTime() - new Date(left.record.createdAt).getTime())
}

export async function listApiTokens(userId: string, now: Date = new Date()): Promise<ApiTokenView[]> {
  if (!userId) return []
  const records = await listRecords(userId)
  return records.map((item) => toView(item.record, now))
}

export async function createApiToken(
  userId: string,
  input: CreateApiTokenInput,
  now: Date = new Date()
): Promise<{ ok: true; token: string; tokenView: ApiTokenView } | { ok: false; reason: string }> {
  if (!userId) return { ok: false, reason: '缺少用户信息' }
  const existing = await listRecords(userId)
  if (existing.length >= API_TOKEN_MAX_PER_USER) {
    return { ok: false, reason: `最多创建 ${API_TOKEN_MAX_PER_USER} 个 API Token` }
  }
  const rawName = input.name ?? ''
  if (typeof rawName !== 'string') return { ok: false, reason: 'Token 名称必须为字符串' }
  const name = rawName.trim().slice(0, API_TOKEN_MAX_NAME_LENGTH) || '未命名 Token'
  const scopes = normalizeApiTokenScopes(input.scopes)
  let expiresAt: string | null = null
  if (input.expiresInDays !== undefined && input.expiresInDays !== null) {
    const days = Number(input.expiresInDays)
    if (!Number.isFinite(days) || days <= 0 || days > API_TOKEN_MAX_EXPIRES_DAYS) {
      return { ok: false, reason: `有效期需在 1-${API_TOKEN_MAX_EXPIRES_DAYS} 天之间` }
    }
    expiresAt = new Date(now.getTime() + Math.trunc(days) * 24 * 60 * 60 * 1000).toISOString()
  }
  const token = `${API_TOKEN_PREFIX}${randomBytes(24).toString('base64url')}`
  const record: ApiTokenRecord = {
    id: randomUUID(),
    userId,
    name,
    prefix: token.slice(0, API_TOKEN_PREFIX.length + 6),
    scopes,
    createdAt: now.toISOString(),
    lastUsedAt: null,
    expiresAt,
  }
  await db.setting.create({
    data: {
      key: apiTokenSettingKey(token),
      value: JSON.stringify(record),
      category: API_TOKEN_CATEGORY,
    },
  })
  return { ok: true, token, tokenView: toView(record, now) }
}

export async function revokeApiToken(userId: string, tokenId: string): Promise<boolean> {
  if (!userId || !tokenId) return false
  const records = await listRecords(userId)
  const target = records.find((item) => item.record.id === tokenId)
  if (!target) return false
  await db.setting.delete({ where: { key: target.key } }).catch(() => {})
  return true
}

/**
 * 校验 Bearer token：命中 Setting 后复验用户状态与过期时间，
 * 并按 60 秒节流更新 lastUsedAt。无效返回 null。
 */
export async function verifyApiToken(token: string | null | undefined, now: Date = new Date()): Promise<VerifiedApiToken | null> {
  if (!token || !token.startsWith(API_TOKEN_PREFIX)) return null
  const settingKey = apiTokenSettingKey(token)
  try {
    const row = await db.setting.findUnique({ where: { key: settingKey } })
    const record = parseRecord(row?.value)
    if (!record || isApiTokenExpired(record, now)) return null
    const user = await db.user.findUnique({
      where: { id: record.userId },
      select: { id: true, username: true, role: true, status: true },
    })
    if (!user || user.status === 'disabled') return null
    const lastUsed = record.lastUsedAt ? new Date(record.lastUsedAt).getTime() : 0
    if (!Number.isFinite(lastUsed) || now.getTime() - lastUsed > 60_000) {
      const updated: ApiTokenRecord = { ...record, lastUsedAt: now.toISOString() }
      void db.setting.update({
        where: { key: settingKey },
        data: { value: JSON.stringify(updated) },
      }).catch(() => {})
    }
    return {
      userId: user.id,
      username: user.username,
      role: user.role,
      tokenId: record.id,
      scopes: record.scopes,
      settingKey,
    }
  } catch {
    return null
  }
}
