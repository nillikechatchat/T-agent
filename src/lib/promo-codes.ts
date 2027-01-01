// ====================================================
// 促销码 / 优惠码（付费转化）
//
// 复用 Setting 表：key = 'promo:<CODE>'，value 为 JSON：
//   { code, createdBy, type: 'percent' | 'fixed', value, planId?, maxUses,
//     usedCount, expiresAt?, note?, disabled?, createdAt, lastUsedAt? }
// 用户兑换记录：key = 'promo-redemption:<userId>:<CODE>'
// ====================================================

import { randomBytes } from 'node:crypto'
import { db } from '@/lib/db'

export const PROMO_KEY_PREFIX = 'promo:'
export const PROMO_REDEMPTION_KEY_PREFIX = 'promo-redemption:'
const PROMO_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export type PromoDiscountType = 'percent' | 'fixed'

export interface PromoCodeRecord {
  code: string
  createdBy: string
  type: PromoDiscountType
  value: number
  planId?: string
  maxUses: number
  usedCount: number
  expiresAt: string | null
  note: string
  createdAt: string
  disabled?: boolean
  lastUsedAt?: string
}

export interface PromoRedemption {
  code: string
  userId: string
  planId?: string
  redeemedAt: string
}

export function generatePromoCode(length = 10): string {
  const bytes = randomBytes(length)
  let code = ''
  for (let i = 0; i < length; i += 1) {
    code += PROMO_ALPHABET[bytes[i] % PROMO_ALPHABET.length]
  }
  return code
}

export function normalizePromoCode(input: string): string {
  return input.trim().toUpperCase()
}

export function promoKey(code: string): string {
  return `${PROMO_KEY_PREFIX}${normalizePromoCode(code)}`
}

export function promoRedemptionKey(userId: string, code: string): string {
  return `${PROMO_REDEMPTION_KEY_PREFIX}${userId}:${normalizePromoCode(code)}`
}

export function parsePromoValue(code: string, raw: string): PromoCodeRecord | null {
  try {
    const parsed = JSON.parse(raw) as Partial<PromoCodeRecord>
    if (parsed.type !== 'percent' && parsed.type !== 'fixed') return null
    const value = Number(parsed.value)
    if (!Number.isFinite(value) || value <= 0) return null
    return {
      code: normalizePromoCode(code),
      createdBy: typeof parsed.createdBy === 'string' ? parsed.createdBy : '',
      type: parsed.type,
      value,
      planId: typeof parsed.planId === 'string' && parsed.planId ? parsed.planId : undefined,
      maxUses: typeof parsed.maxUses === 'number' ? Math.trunc(parsed.maxUses) : 1,
      usedCount: typeof parsed.usedCount === 'number' ? Math.trunc(parsed.usedCount) : 0,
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

export function isPromoUsable(
  record: PromoCodeRecord,
  options: { now?: Date; planId?: string; userId?: string } = {}
): { ok: boolean; reason?: string } {
  const now = options.now ?? new Date()
  if (record.disabled) return { ok: false, reason: '优惠码已停用' }
  if (record.usedCount >= record.maxUses) return { ok: false, reason: '优惠码已用完' }
  if (record.expiresAt) {
    const expires = new Date(record.expiresAt).getTime()
    if (!Number.isFinite(expires) || expires <= now.getTime()) {
      return { ok: false, reason: '优惠码已过期' }
    }
  }
  if (record.planId && options.planId && record.planId !== options.planId) {
    return { ok: false, reason: '优惠码不适用于该套餐' }
  }
  if (options.userId && record.createdBy === options.userId) {
    return { ok: false, reason: '不能兑换自己创建的优惠码' }
  }
  return { ok: true }
}

export function calculatePromoDiscount(
  record: PromoCodeRecord,
  amountCny: number
): { discountCny: number; finalCny: number; stripePercentOff?: number } {
  const amount = Math.max(0, Number(amountCny) || 0)
  if (record.type === 'percent') {
    const percentOff = Math.min(100, Math.max(1, Math.trunc(record.value)))
    const discountCny = Number(((amount * percentOff) / 100).toFixed(2))
    return { discountCny, finalCny: Math.max(0, Number((amount - discountCny).toFixed(2))), stripePercentOff: percentOff }
  }
  const discountCny = Math.min(amount, Number(record.value.toFixed(2)))
  return { discountCny, finalCny: Math.max(0, Number((amount - discountCny).toFixed(2))) }
}

export function isStripeNativePromo(record: PromoCodeRecord): boolean {
  // 百分比走 percent_off；固定金额走 amount_off，两者均可由 Stripe Coupon 原生承担。
  return record.type === 'percent' || record.type === 'fixed'
}

export async function createPromoCode(options: {
  createdBy: string
  type: PromoDiscountType
  value: number
  planId?: string
  maxUses?: number
  expiresAt?: Date | null
  code?: string
  note?: string
}): Promise<PromoCodeRecord> {
  const value = options.type === 'percent'
    ? Math.min(100, Math.max(1, Math.trunc(options.value)))
    : Number(Math.max(0.01, options.value).toFixed(2))
  const maxUses = Math.min(Math.max(Math.trunc(options.maxUses ?? 1), 1), 10000)
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const code = normalizePromoCode(
      options.code && attempt === 0 ? options.code : generatePromoCode()
    )
    if (!/^[A-Z0-9_-]{4,32}$/.test(code)) {
      throw new Error('优惠码需为 4-32 位大写字母、数字、下划线或连字符')
    }
    const key = promoKey(code)
    const existing = await db.setting.findUnique({ where: { key } })
    if (existing) {
      if (options.code && attempt === 0) throw new Error('优惠码已存在')
      continue
    }
    const record: PromoCodeRecord = {
      code,
      createdBy: options.createdBy,
      type: options.type,
      value,
      planId: options.planId || undefined,
      maxUses,
      usedCount: 0,
      expiresAt: options.expiresAt ? options.expiresAt.toISOString() : null,
      note: options.note || '',
      createdAt: new Date().toISOString(),
    }
    await db.setting.create({
      data: { key, value: JSON.stringify(record), category: 'promo' },
    })
    return record
  }
  throw new Error('优惠码生成失败，请重试')
}

export async function listPromoCodes(): Promise<PromoCodeRecord[]> {
  const rows = await db.setting.findMany({
    where: { category: 'promo', key: { startsWith: PROMO_KEY_PREFIX } },
    orderBy: { updatedAt: 'desc' },
  })
  const records: PromoCodeRecord[] = []
  for (const row of rows) {
    const record = parsePromoValue(row.key.slice(PROMO_KEY_PREFIX.length), row.value)
    if (record) records.push(record)
  }
  return records
}

export async function getPromoCode(code: string): Promise<PromoCodeRecord | null> {
  const normalized = normalizePromoCode(code)
  const row = await db.setting.findUnique({ where: { key: promoKey(normalized) } })
  if (!row) return null
  return parsePromoValue(normalized, row.value)
}

export async function setPromoCodeDisabled(
  code: string,
  disabled: boolean
): Promise<PromoCodeRecord | null> {
  const normalized = normalizePromoCode(code)
  const key = promoKey(normalized)
  const row = await db.setting.findUnique({ where: { key } })
  if (!row) return null
  const record = parsePromoValue(normalized, row.value)
  if (!record) return null
  const next: PromoCodeRecord = { ...record, disabled }
  await db.setting.update({ where: { key }, data: { value: JSON.stringify(next) } })
  return next
}

export async function listUserPromoRedemptions(userId: string): Promise<PromoRedemption[]> {
  const rows = await db.setting.findMany({
    where: {
      category: 'promo-redemption',
      key: { startsWith: `${PROMO_REDEMPTION_KEY_PREFIX}${userId}:` },
    },
    orderBy: { updatedAt: 'desc' },
  })
  const records: PromoRedemption[] = []
  for (const row of rows) {
    try {
      const parsed = JSON.parse(row.value) as Partial<PromoRedemption>
      if (parsed?.userId === userId && parsed.code) {
        records.push({
          code: normalizePromoCode(parsed.code),
          userId,
          planId: parsed.planId,
          redeemedAt: parsed.redeemedAt || row.updatedAt?.toISOString?.() || new Date().toISOString(),
        })
      }
    } catch {
      continue
    }
  }
  return records
}

export async function validatePromoCode(options: {
  code: string
  userId: string
  planId?: string
  now?: Date
}): Promise<
  | { ok: true; record: PromoCodeRecord }
  | { ok: false; reason: string }
> {
  const record = await getPromoCode(options.code)
  if (!record) return { ok: false, reason: '优惠码不存在' }
  const usable = isPromoUsable(record, {
    now: options.now,
    planId: options.planId,
    userId: options.userId,
  })
  if (!usable.ok) return { ok: false, reason: usable.reason || '优惠码不可用' }
  const existing = await db.setting.findUnique({
    where: { key: promoRedemptionKey(options.userId, record.code) },
  })
  if (existing) return { ok: false, reason: '该优惠码已兑换过' }
  return { ok: true, record }
}

export async function redeemPromoCode(options: {
  code: string
  userId: string
  planId?: string
  now?: Date
}): Promise<
  | { ok: true; record: PromoCodeRecord; redemption: PromoRedemption }
  | { ok: false; reason: string }
> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const validated = await validatePromoCode(options)
    if (!validated.ok) return validated
    const now = options.now ?? new Date()
    const record = validated.record
    const redemption: PromoRedemption = {
      code: record.code,
      userId: options.userId,
      planId: options.planId || record.planId,
      redeemedAt: now.toISOString(),
    }
    const next: PromoCodeRecord = {
      ...record,
    createdAt: record.createdAt || new Date().toISOString(),
      usedCount: record.usedCount + 1,
      lastUsedAt: now.toISOString(),
    }
    try {
      // 条件更新保证并发兑换不会突破 maxUses；SQLite 下 updateMany 受影响行数为 0 表示版本已变化
      const updated = await db.setting.updateMany({
        where: { key: promoKey(record.code), value: JSON.stringify({ ...record, createdAt: next.createdAt }) },
        data: { value: JSON.stringify(next) },
      })
      if (updated.count !== 1) continue
      await db.setting.upsert({
        where: { key: promoRedemptionKey(options.userId, record.code) },
        create: {
          key: promoRedemptionKey(options.userId, record.code),
          value: JSON.stringify(redemption),
          category: 'promo-redemption',
        },
        update: { value: JSON.stringify(redemption) },
      })
      return { ok: true, record: next, redemption }
    } catch {
      continue
    }
  }
  return { ok: false, reason: '优惠码已被抢完，请重试或换一个优惠码' }
}

/**
 * 支付成功后核销优惠码：按 [userId, code] 幂等，重复事件不会二次累加 usedCount。
 * 用于 Stripe Checkout 完成回调，避免用户在结算页使用了优惠码但使用次数未计入。
 */
export async function applyPromoUsage(options: {
  code: string
  userId: string
  planId?: string
  now?: Date
}): Promise<{ applied: boolean; record?: PromoCodeRecord }> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const record = await getPromoCode(options.code)
    if (!record) return { applied: false }
    const redemptionKey = promoRedemptionKey(options.userId, record.code)
    const existing = await db.setting.findUnique({ where: { key: redemptionKey } })
    if (existing) return { applied: false }
    const now = options.now ?? new Date()
    const redemption: PromoRedemption = {
      code: record.code,
      userId: options.userId,
      planId: options.planId || record.planId,
      redeemedAt: now.toISOString(),
    }
    const next: PromoCodeRecord = {
      ...record,
      createdAt: record.createdAt || new Date().toISOString(),
      usedCount: record.usedCount + 1,
      lastUsedAt: now.toISOString(),
    }
    try {
      const updated = await db.setting.updateMany({
        where: { key: promoKey(record.code), value: JSON.stringify({ ...record, createdAt: next.createdAt }) },
        data: { value: JSON.stringify(next) },
      })
      if (updated.count !== 1) continue
      await db.setting.upsert({
        where: { key: redemptionKey },
        create: {
          key: redemptionKey,
          value: JSON.stringify(redemption),
          category: 'promo-redemption',
        },
        update: { value: JSON.stringify(redemption) },
      })
      return { applied: true, record: next }
    } catch {
      continue
    }
  }
  return { applied: false }
}
