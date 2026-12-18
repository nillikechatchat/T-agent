import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { invalidateModelPricingCache } from '@/lib/models'
import { withApiMetrics } from '@/lib/api-response-metrics'

export const dynamic = 'force-dynamic'

// PATCH /api/settings/model-pricing/[id] — 更新 ModelPricing
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return withApiMetrics(req, session.response)
  if (session.role !== 'admin') {
    return withApiMetrics(req, NextResponse.json({ error: '只有管理员可以修改模型价格' }, { status: 403 }))
  }

  const { id } = await params
  const existing = await db.modelPricing.findUnique({ where: { id } })
  if (!existing) return withApiMetrics(req, NextResponse.json({ error: '未找到' }, { status: 404 }))

  const body = await req.json()
  const data: Record<string, unknown> = {}
  if (body.modelKey !== undefined) data.modelKey = String(body.modelKey)
  if (body.displayName !== undefined) data.displayName = String(body.displayName)
  if (body.inputPrice !== undefined) data.inputPrice = Number(body.inputPrice) || 0
  if (body.outputPrice !== undefined) data.outputPrice = Number(body.outputPrice) || 0
  if (body.currency !== undefined) data.currency = String(body.currency)
  if (body.enabled !== undefined) data.enabled = Boolean(body.enabled)

  const updated = await db.modelPricing.update({ where: { id }, data })
  invalidateModelPricingCache(existing.modelKey)
  if (existing.modelKey !== updated.modelKey) invalidateModelPricingCache(updated.modelKey)
  return withApiMetrics(req, NextResponse.json({ pricing: updated }))
}

// DELETE /api/settings/model-pricing/[id] — 删除 ModelPricing
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return withApiMetrics(req, session.response)
  if (session.role !== 'admin') {
    return withApiMetrics(req, NextResponse.json({ error: '只有管理员可以修改模型价格' }, { status: 403 }))
  }

  const { id } = await params
  const existing = await db.modelPricing.findUnique({ where: { id } })
  await db.modelPricing.delete({ where: { id } })
  if (existing) invalidateModelPricingCache(existing.modelKey)
  return withApiMetrics(req, NextResponse.json({ ok: true }))
}
