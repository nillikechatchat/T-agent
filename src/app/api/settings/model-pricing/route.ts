import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { invalidateModelPricingCache } from '@/lib/models'
import { withApiMetrics } from '@/lib/api-response-metrics'
import { readJsonBody } from '@/lib/json-body'
import { validateModelPricingInput } from '@/lib/model-pricing-input'

export const dynamic = 'force-dynamic'

// GET /api/settings/model-pricing — 返回所有 ModelPricing 记录
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return withApiMetrics(req, session.response)

  const pricings = await db.modelPricing.findMany({
    orderBy: { createdAt: 'desc' },
  })
  return withApiMetrics(req, NextResponse.json({ pricings }))
}

// POST /api/settings/model-pricing — 创建新的 ModelPricing
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return withApiMetrics(req, session.response)
  if (session.role !== 'admin') {
    return withApiMetrics(req, NextResponse.json({ error: '只有管理员可以修改模型价格' }, { status: 403 }))
  }

  try {
    const parsed = await readJsonBody(req)
    if (!parsed.ok) return withApiMetrics(req, parsed.response)
    const validated = validateModelPricingInput(parsed.body)
    if (!validated.ok) {
      return withApiMetrics(req, NextResponse.json({ error: validated.error }, { status: 400 }))
    }

    const pricing = await db.modelPricing.create({
      data: validated.value as {
        modelKey: string; displayName: string; inputPrice: number
        outputPrice: number; currency: string; enabled: boolean
      },
    })
    invalidateModelPricingCache(pricing.modelKey)
    return withApiMetrics(req, NextResponse.json({ pricing }, { status: 201 }))
  } catch (e) {
    // 唯一约束冲突
    if ((e as Error).message?.includes('Unique constraint')) {
      return withApiMetrics(req, NextResponse.json({ error: '该 modelKey 已存在，请使用 PATCH 更新' }, { status: 409 }))
    }
    return withApiMetrics(req, NextResponse.json({ error: '操作失败' }, { status: 500 }))
  }
}
