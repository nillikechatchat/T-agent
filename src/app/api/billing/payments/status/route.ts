import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { getPaymentOrderForUser, resolvePaymentOrderStatus } from '@/lib/payments'

export const dynamic = 'force-dynamic'

// GET /api/billing/payments/status?outTradeNo=... — 查询当前用户扫码订单状态
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const outTradeNo = req.nextUrl.searchParams.get('outTradeNo')?.trim() || ''
  if (!outTradeNo || outTradeNo.length > 80) {
    return NextResponse.json({ error: 'outTradeNo 参数无效' }, { status: 400 })
  }

  const order = await getPaymentOrderForUser(outTradeNo, session.userId)
  if (!order) {
    return NextResponse.json({ error: '订单不存在或无权访问' }, { status: 404 })
  }

  return NextResponse.json({
    order: {
      outTradeNo: order.outTradeNo,
      status: resolvePaymentOrderStatus(order),
      provider: order.provider,
      planId: order.planId,
      amount: order.amount,
      months: order.months,
      createdAt: order.createdAt,
      expiresAt: order.expiresAt,
      paidAt: order.paidAt ?? null,
      tradeNo: order.tradeNo ?? null,
    },
  })
}
