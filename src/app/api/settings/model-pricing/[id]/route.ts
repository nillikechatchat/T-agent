import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { invalidateModelPricingCache } from '@/lib/models'
import { withApiMetrics } from '@/lib/api-response-metrics'
import { readJsonBody } from '@/lib/json-body'
import { validateModelPricingInput } from '@/lib/model-pricing-input'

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

  try {
    const parsed = await readJsonBody(req)
    if (!parsed.ok) return withApiMetrics(req, parsed.response)
    const validated = validateModelPricingInput(parsed.body, { partial: true })
    if (!validated.ok) {
      return withApiMetrics(req, NextResponse.json({ error: validated.error }, { status: 400 }))
    }
    const data = validated.value

    const updated = await db.modelPricing.update({ where: { id }, data })
    invalidateModelPricingCache(existing.modelKey)
    if (existing.modelKey !== updated.modelKey) invalidateModelPricingCache(updated.modelKey)
    return withApiMetrics(req, NextResponse.json({ pricing: updated }))
  } catch {
    return withApiMetrics(req, NextResponse.json({ error: '操作失败' }, { status: 500 }))
  }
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
  try {
    await db.modelPricing.delete({ where: { id } })
    if (existing) invalidateModelPricingCache(existing.modelKey)
    return withApiMetrics(req, NextResponse.json({ ok: true }))
  } catch {
    return withApiMetrics(req, NextResponse.json({ error: '操作失败' }, { status: 500 }))
  }
}
