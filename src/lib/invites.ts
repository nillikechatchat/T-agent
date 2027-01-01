// ====================================================
// 邀请码（自助注册入口）
//
// 存储：复用 Setting 表，key = 'invite:<CODE>'，value 为 JSON：
//   { createdBy, maxUses, usedCount, expiresAt, note }
// 这样无需改 Prisma schema；管理员创建，注册时消费。
// ====================================================

import { randomBytes } from 'node:crypto'
import { db } from '@/lib/db'

export const INVITE_KEY_PREFIX = 'invite:'
const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export interface InviteCodeRecord {
  code: string
  createdBy: string
  maxUses: number
  usedCount: number
  expiresAt: string | null
  note: string
  createdAt: string
  disabled?: boolean
  lastUsedAt?: string
}

export function generateInviteCode(length = 8): string {
  const bytes = randomBytes(length)
  let code = ''
  for (let i = 0; i < length; i += 1) {
    code += INVITE_ALPHABET[bytes[i] % INVITE_ALPHABET.length]
  }
  return code
}

export function normalizeInviteCode(input: string): string {
  return input.trim().toUpperCase()
}

export function invitePrefKey(code: string): string {
  return `${INVITE_KEY_PREFIX}${normalizeInviteCode(code)}`
}

export function parseInviteValue(code: string, raw: string): InviteCodeRecord | null {
  try {
    const parsed = JSON.parse(raw) as Partial<InviteCodeRecord>
    return {
      code: normalizeInviteCode(code),
      createdBy: typeof parsed.createdBy === 'string' ? parsed.createdBy : '',
      maxUses: typeof parsed.maxUses === 'number' ? parsed.maxUses : 1,
      usedCount: typeof parsed.usedCount === 'number' ? parsed.usedCount : 0,
      expiresAt: typeof parsed.expiresAt === 'string' ? parsed.expiresAt : null,
      note: typeof parsed.note === 'string' ? parsed.note : '',
      createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : '',
      disabled: parsed.disabled === true,
      lastUsedAt: typeof parsed.lastUsedAt === 'string' ? parsed.lastUsedAt : undefined,
    }
  } catch {
    return null
  }
}

export function isInviteUsable(record: InviteCodeRecord, now: Date = new Date()): { ok: boolean; reason?: string } {
  if (record.disabled) return { ok: false, reason: '邀请码已停用' }
  if (record.usedCount >= record.maxUses) return { ok: false, reason: '邀请码已用完' }
  if (record.expiresAt) {
    const expires = new Date(record.expiresAt).getTime()
    if (!Number.isFinite(expires) || expires <= now.getTime()) {
      return { ok: false, reason: '邀请码已过期' }
    }
  }
  return { ok: true }
}

export async function createInviteCode(options: {
  createdBy: string
  maxUses?: number
  expiresAt?: Date | null
  note?: string
}): Promise<InviteCodeRecord> {
  const maxUses = Math.min(Math.max(Math.trunc(options.maxUses ?? 1), 1), 1000)
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = generateInviteCode()
    const key = invitePrefKey(code)
    const existing = await db.setting.findUnique({ where: { key } })
    if (existing) continue
    const record: InviteCodeRecord = {
      code,
      createdBy: options.createdBy,
      maxUses,
      usedCount: 0,
      expiresAt: options.expiresAt ? options.expiresAt.toISOString() : null,
      note: options.note || '',
      createdAt: new Date().toISOString(),
    }
    await db.setting.create({
      data: { key, value: JSON.stringify(record), category: 'invite' },
    })
    return record
  }
  throw new Error('邀请码生成失败，请重试')
}

export async function listInviteCodes(createdBy?: string): Promise<InviteCodeRecord[]> {
  const rows = await db.setting.findMany({
    where: { category: 'invite', key: { startsWith: INVITE_KEY_PREFIX } },
    orderBy: { updatedAt: 'desc' },
  })
  const records: InviteCodeRecord[] = []
  for (const row of rows) {
    const code = row.key.slice(INVITE_KEY_PREFIX.length)
    const record = parseInviteValue(code, row.value)
    if (!record) continue
    if (createdBy && record.createdBy !== createdBy) continue
    records.push(record)
  }
  return records
}

function isConditionalUpdateConflict(error: unknown): boolean {
  const code = (error as { code?: unknown })?.code
  return code === 'P2025' || code === 'P2002' || code === 'P2034'
}

export async function consumeInviteCode(
  code: string,
  now: Date = new Date()
): Promise<{ ok: true; record: InviteCodeRecord } | { ok: false; reason: string }> {
  const normalized = normalizeInviteCode(code)
  const key = invitePrefKey(normalized)
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const row = await db.setting.findUnique({ where: { key } })
    if (!row) return { ok: false, reason: '邀请码不存在' }
    const record = parseInviteValue(normalized, row.value)
    if (!record) return { ok: false, reason: '邀请码数据无效' }
    const usable = isInviteUsable(record, now)
    if (!usable.ok) return { ok: false, reason: usable.reason || '邀请码不可用' }
    const next: InviteCodeRecord = {
      ...record,
      usedCount: record.usedCount + 1,
      lastUsedAt: now.toISOString(),
    }
    try {
      await db.setting.update({
        where: { key, value: row.value },
        data: { value: JSON.stringify(next) },
      })
      return { ok: true, record: next }
    } catch (error) {
      if (isConditionalUpdateConflict(error)) continue
      return { ok: false, reason: '邀请码校验失败，请稍后重试' }
    }
  }
  return { ok: false, reason: '邀请码正在被使用，请稍后重试' }
}

export async function setInviteCodeDisabled(
  code: string,
  disabled: boolean
): Promise<InviteCodeRecord | null> {
  const key = invitePrefKey(code)
  const row = await db.setting.findUnique({ where: { key } })
  if (!row) return null
  const record = parseInviteValue(code, row.value)
  if (!record) return null
  const next: InviteCodeRecord = { ...record, disabled }
  await db.setting.update({ where: { key }, data: { value: JSON.stringify(next) } })
  return next
}
