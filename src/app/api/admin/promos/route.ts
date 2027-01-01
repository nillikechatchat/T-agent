import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { createPromoCode, listPromoCodes, setPromoCodeDisabled } from '@/lib/promo-codes'
import { getBillingPlans } from '@/lib/billing'
import { readJsonBody } from '@/lib/json-body'
import { recordAudit } from '@/lib/protocol-stack/audit-log'
import { resolveClientIp } from '@/lib/client-ip'
import { isValidRedeemCode, normalizeRedeemCode } from '@/lib/billing-code-input'

export const dynamic = 'force-dynamic'

const DAY_MS = 24 * 60 * 60 * 1000

// GET /api/admin/promos — 优惠码列表（仅管理员）
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '需要管理员权限' }, { status: 403 })
  }
  const promos = await listPromoCodes()
  const now = Date.now()
  return NextResponse.json({
    promos,
    summary: {
      total: promos.length,
      active: promos.filter((promo) =>
        !promo.disabled &&
        promo.usedCount < promo.maxUses &&
        (!promo.expiresAt || new Date(promo.expiresAt).getTime() > now)
      ).length,
      used: promos.reduce((sum, promo) => sum + promo.usedCount, 0),
      disabled: promos.filter((promo) => promo.disabled).length,
    },
  })
}

// POST /api/admin/promos — 创建优惠码（仅管理员）
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '需要管理员权限' }, { status: 403 })
  }
  const parsed = await readJsonBody<{
    code?: string
    type?: string
    value?: number
    planId?: string
    maxUses?: number
    expiresInDays?: number
    note?: string
  }>(req)
  if (!parsed.ok) return parsed.response
  const { code, type, value, planId, maxUses, expiresInDays, note } = parsed.body
  if (code !== undefined && !isValidRedeemCode(code)) {
    return NextResponse.json({ error: 'code 格式不正确' }, { status: 400 })
  }
  if (note !== undefined && typeof note !== 'string') {
    return NextResponse.json({ error: 'note 必须是字符串' }, { status: 400 })
  }
  if (type !== 'percent' && type !== 'fixed') {
    return NextResponse.json({ error: 'type 必须为 percent 或 fixed' }, { status: 400 })
  }
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return NextResponse.json({ error: 'value 必须是正数' }, { status: 400 })
  }
  if (type === 'percent' && value > 100) {
    return NextResponse.json({ error: '百分比折扣不能超过 100' }, { status: 400 })
  }
  if (maxUses !== undefined && (
    typeof maxUses !== 'number' || !Number.isFinite(maxUses) || !Number.isInteger(maxUses) || maxUses < 1
  )) {
    return NextResponse.json({ error: 'maxUses 必须是正整数' }, { status: 400 })
  }
  if (planId && !getBillingPlans().some((plan) => plan.id === planId)) {
    return NextResponse.json({ error: `未知套餐: ${planId}` }, { status: 400 })
  }
  if (expiresInDays !== undefined && (
    typeof expiresInDays !== 'number' || !Number.isFinite(expiresInDays) || expiresInDays <= 0 || expiresInDays > 3650
  )) {
    return NextResponse.json({ error: 'expiresInDays 必须是 1-3650 之间的正数' }, { status: 400 })
  }
  const expiresAt = expiresInDays ? new Date(Date.now() + expiresInDays * DAY_MS) : null
  try {
    const promo = await createPromoCode({
      createdBy: session.userId,
      code,
      type,
      value,
      planId,
      maxUses,
      expiresAt,
      note,
    })
    await recordAudit({
      action: 'billing.promo_created',
      userId: session.userId,
      resource: `promo:${promo.code}`,
      details: {
        type: promo.type,
        value: promo.value,
        planId: promo.planId ?? null,
        maxUses: promo.maxUses,
        expiresAt: promo.expiresAt,
      },
      ipAddress: resolveClientIp(req),
      userAgent: req.headers.get('user-agent') || '',
    })
    return NextResponse.json({ promo }, { status: 201 })
  } catch (error) {
    // 业务校验错误（如「优惠码已存在」）可安全展示；其余异常一律脱敏，避免泄漏内部细节
    const message = error instanceof Error ? error.message : ''
    const safeMessage = /^(优惠码|折扣|套餐)/.test(message) ? message : '创建优惠码失败'
    return NextResponse.json({ error: safeMessage }, { status: 400 })
  }
}

// PATCH /api/admin/promos — 停用 / 恢复优惠码
export async function PATCH(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '需要管理员权限' }, { status: 403 })
  }
  const parsed = await readJsonBody<{ code?: string; disabled?: boolean }>(req)
  if (!parsed.ok) return parsed.response
  const { code, disabled } = parsed.body
  if (!isValidRedeemCode(code) || typeof disabled !== 'boolean') {
    return NextResponse.json({ error: 'code 与 disabled 必填' }, { status: 400 })
  }
  const promo = await setPromoCodeDisabled(normalizeRedeemCode(code), disabled)
  if (!promo) return NextResponse.json({ error: '优惠码不存在' }, { status: 404 })
  await recordAudit({
    action: 'billing.promo_updated',
    userId: session.userId,
    resource: `promo:${promo.code}`,
    details: { disabled, usedCount: promo.usedCount, maxUses: promo.maxUses },
    ipAddress: resolveClientIp(req),
    userAgent: req.headers.get('user-agent') || '',
  })
  return NextResponse.json({ ok: true, promo })
}
