import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { getBillingPlans } from '@/lib/billing'
import { createPaymentOrder, isWechatPayEnabled, resolveWechatAmount, signWechatRequest } from '@/lib/payments'
import { readJsonBody } from '@/lib/json-body'
import { logger } from '@/lib/logger'

export const dynamic = 'force-dynamic'

// POST /api/payments/wechat/checkout — 微信支付 Native 下单（返回 code_url）
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  if (!isWechatPayEnabled()) {
    return NextResponse.json({ error: '未配置微信支付渠道（WECHAT_PAY_MCH_ID / WECHAT_PAY_API_V3_KEY）' }, { status: 503 })
  }
  const parsed = await readJsonBody<{ planId?: string; months?: number }>(req)
  if (!parsed.ok) return parsed.response
  const { planId } = parsed.body
  if (!planId) return NextResponse.json({ error: 'planId 必填' }, { status: 400 })

  const plan = getBillingPlans().find((item) => item.id === planId)
  if (!plan) return NextResponse.json({ error: `未知套餐: ${planId}` }, { status: 400 })
  if (plan.wechatPurchasable === false) return NextResponse.json({ error: '该套餐不支持微信支付购买' }, { status: 400 })
  const amount = resolveWechatAmount(plan)
  if (amount === null) {
    return NextResponse.json({ error: '该套餐未配置微信支付价格（alipayAmount / priceCny）' }, { status: 400 })
  }

  const months = Math.min(12, Math.max(1, Math.trunc(Number(parsed.body.months ?? 1)) || 1))
  const outTradeNo = `TG${Date.now()}${Math.random().toString(36).slice(2, 8).toUpperCase()}`
  const notifyUrl = (process.env.WECHAT_PAY_NOTIFY_URL || `${req.nextUrl.origin}/api/payments/wechat/notify`).replace(/\/$/, '')
  const totalAmount = Number((amount * months).toFixed(2))

  const body = JSON.stringify({
    appid: process.env.WECHAT_PAY_APP_ID || '',
    mchid: process.env.WECHAT_PAY_MCH_ID || '',
    description: `${plan.name}（${months} 个月）`,
    out_trade_no: outTradeNo,
    notify_url: notifyUrl,
    amount: { total: Math.round(totalAmount * 100), currency: 'CNY' },
    attach: JSON.stringify({ userId: session.userId, planId: plan.id, months }),
  })

  const urlPath = '/v3/pay/transactions/native'
  const timestamp = Math.floor(Date.now() / 1000).toString()
  const nonce = Math.random().toString(36).slice(2, 14)
  const signature = signWechatRequest({ method: 'POST', url: urlPath, timestamp, nonce, body })
  const authorization = [
    'WECHATPAY2-SHA256-RSA2048',
    `mchid="${process.env.WECHAT_PAY_MCH_ID || ''}"`,
    `nonce_str="${nonce}"`,
    `timestamp="${timestamp}"`,
    `serial_no="${process.env.WECHAT_PAY_CERT_SERIAL || ''}"`,
    `signature="${signature}"`,
  ].join(',')

  try {
    const response = await fetch(`https://api.mch.weixin.qq.com${urlPath}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: authorization,
        'User-Agent': process.env.WECHAT_PAY_USER_AGENT || 'T-agent/1.0',
      },
      body,
    })
    const data = (await response.json()) as { code_url?: string; message?: string; code?: string }
    if (!data.code_url) {
      return NextResponse.json({ error: data.message || '创建微信订单失败' }, { status: 502 })
    }
    await createPaymentOrder({
      outTradeNo,
      provider: 'wechat',
      userId: session.userId,
      planId: plan.id,
      amount: totalAmount,
      months,
    })
    return NextResponse.json({ codeUrl: data.code_url, outTradeNo, amount: totalAmount, months })
  } catch (error) {
    logger.error('创建微信订单失败', { userId: session.userId, planId, error: error instanceof Error ? error.message : String(error) })
    return NextResponse.json(
      { error: '创建微信订单失败，请稍后重试' },
      { status: 500 }
    )
  }
}
