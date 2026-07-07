import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'

export const dynamic = 'force-dynamic'

// GET /api/settings/model-pricing — 返回所有 ModelPricing 记录
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const pricings = await db.modelPricing.findMany({
    orderBy: { createdAt: 'desc' },
  })
  return NextResponse.json({ pricings })
}

// POST /api/settings/model-pricing — 创建新的 ModelPricing
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '只有管理员可以修改模型价格' }, { status: 403 })
  }

  try {
    const body = await req.json()
    const { modelKey, displayName, inputPrice, outputPrice, currency } = body

    if (!modelKey || typeof modelKey !== 'string') {
      return NextResponse.json({ error: 'modelKey 必填' }, { status: 400 })
    }
    if (inputPrice === undefined || outputPrice === undefined) {
      return NextResponse.json({ error: 'inputPrice 和 outputPrice 必填' }, { status: 400 })
    }

    const pricing = await db.modelPricing.create({
      data: {
        modelKey: String(modelKey),
        displayName: String(displayName || ''),
        inputPrice: Number(inputPrice) || 0,
        outputPrice: Number(outputPrice) || 0,
        currency: String(currency || 'CNY'),
      },
    })
    return NextResponse.json({ pricing }, { status: 201 })
  } catch (e) {
    // 唯一约束冲突
    if ((e as Error).message?.includes('Unique constraint')) {
      return NextResponse.json({ error: '该 modelKey 已存在，请使用 PATCH 更新' }, { status: 409 })
    }
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
