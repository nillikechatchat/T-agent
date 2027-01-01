import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { getBillingPlans } from '@/lib/billing'
import { alipayGateway, createPaymentOrder, isAlipayEnabled, resolveAlipayAmount, signAlipayParams } from '@/lib/payments'
import { readJsonBody } from '@/lib/json-body'
import { logger } from '@/lib/logger'

export const dynamic = 'force-dynamic'

function shanghaiTimestamp(date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date)
  const pick = (type: string) => parts.find((p) => p.type === type)?.value ?? '00'
  return `${pick('year')}-${pick('month')}-${pick('day')} ${pick('hour')}:${pick('minute')}:${pick('second')}`
}

// POST /api/payments/alipay/checkout — 创建支付宝当面付（precreate）二维码
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  if (!isAlipayEnabled()) {
    return NextResponse.json({ error: '未配置支付宝渠道（ALIPAY_APP_ID / ALIPAY_PRIVATE_KEY）' }, { status: 503 })
  }
  const parsed = await readJsonBody<{ planId?: string; months?: number }>(req)
  if (!parsed.ok) return parsed.response
  const { planId } = parsed.body
  if (!planId) return NextResponse.json({ error: 'planId 必填' }, { status: 400 })

  const plan = getBillingPlans().find((item) => item.id === planId)
  if (!plan) return NextResponse.json({ error: `未知套餐: ${planId}` }, { status: 400 })
  if (plan.alipayPurchasable === false) return NextResponse.json({ error: '该套餐不支持支付宝购买' }, { status: 400 })
  const amount = resolveAlipayAmount(plan)
  if (amount === null) {
    return NextResponse.json({ error: '该套餐未配置支付宝价格（alipayAmount / priceCny）' }, { status: 400 })
  }

  const months = Math.min(12, Math.max(1, Math.trunc(Number(parsed.body.months ?? 1)) || 1))
  const totalAmount = Number((amount * months).toFixed(2))
  const outTradeNo = `TG${Date.now()}${Math.random().toString(36).slice(2, 8).toUpperCase()}`
  const notifyUrl = (process.env.ALIPAY_NOTIFY_URL || `${req.nextUrl.origin}/api/payments/alipay/notify`).replace(/\/$/, '')

  const bizContent = JSON.stringify({
    out_trade_no: outTradeNo,
    total_amount: totalAmount.toFixed(2),
    subject: `${plan.name}（${months} 个月）`,
    product_code: 'FACE_TO_FACE_PAYMENT',
    timeout_express: '30m',
  })
  const params: Record<string, string> = {
    app_id: process.env.ALIPAY_APP_ID as string,
    method: 'alipay.trade.precreate',
    format: 'JSON',
    charset: 'utf-8',
    sign_type: 'RSA2',
    timestamp: shanghaiTimestamp(),
    version: '1.0',
    notify_url: notifyUrl,
    biz_content: bizContent,
    passback_params: encodeURIComponent(JSON.stringify({ userId: session.userId, planId: plan.id, months })),
  }
  try {
    params.sign = signAlipayParams(params, process.env.ALIPAY_PRIVATE_KEY as string)
    const form = new URLSearchParams(params)
    const response = await fetch(alipayGateway(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8' },
      body: form.toString(),
    })
    const data = (await response.json()) as {
      alipay_trade_precreate_response?: { code?: string; msg?: string; sub_msg?: string; qr_code?: string }
    }
    const result = data.alipay_trade_precreate_response
    if (!result || result.code !== '10000' || !result.qr_code) {
      return NextResponse.json(
        { error: result?.sub_msg || result?.msg || '创建支付宝订单失败' },
        { status: 502 }
      )
    }
    await createPaymentOrder({
      outTradeNo,
      provider: 'alipay',
      userId: session.userId,
      planId: plan.id,
      amount: totalAmount,
      months,
    })
    return NextResponse.json({ qrCode: result.qr_code, outTradeNo, amount: totalAmount, months })
  } catch (error) {
    logger.error('创建支付宝订单失败', { userId: session.userId, planId, error: error instanceof Error ? error.message : String(error) })
    return NextResponse.json(
      { error: '创建支付宝订单失败，请稍后重试' },
      { status: 500 }
    )
  }
}
