import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { AVAILABLE_MODELS } from '@/lib/models'

export const dynamic = 'force-dynamic'

// 美元 → 元汇率（与 models.ts 保持一致）
const USD_TO_CNY = 7.2

// POST /api/settings/model-pricing/initialize — 将 AVAILABLE_MODELS 的价格初始化到 DB（批量 upsert）
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '只有管理员可以初始化模型价格' }, { status: 403 })
  }

  let count = 0
  for (const m of AVAILABLE_MODELS) {
    // 硬编码价格为美元，× 7.2 转换为元
    const inputPrice = Math.round(m.pricing.input * USD_TO_CNY * 1000) / 1000
    const outputPrice = Math.round(m.pricing.output * USD_TO_CNY * 1000) / 1000

    await db.modelPricing.upsert({
      where: { modelKey: m.id },
      update: {
        displayName: m.name,
        inputPrice,
        outputPrice,
      },
      create: {
        modelKey: m.id,
        displayName: m.name,
        inputPrice,
        outputPrice,
        currency: 'CNY',
        enabled: true,
      },
    })
    count++
  }

  return NextResponse.json({ initialized: count })
}
