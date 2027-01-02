import { NextRequest } from 'next/server'
import { applyAlipayPayment, isAlipayEnabled, verifyAlipaySign } from '@/lib/payments'
import { createNamedLogger } from '@/lib/logger'
import { readWebhookBody, MAX_WEBHOOK_BODY_BYTES } from '@/lib/webhook-body'
import { normalizeBillingUserId, userExists } from '@/lib/billing-user'

export const dynamic = 'force-dynamic'

const logger = createNamedLogger('alipay-notify')

// POST /api/payments/alipay/notify — 支付宝异步通知（验签 + 幂等开通）
export async function POST(req: NextRequest) {
  if (!isAlipayEnabled()) {
    return new Response('fail', { status: 503 })
  }
  const declared = Number(req.headers.get('content-length') || 0)
  if (Number.isFinite(declared) && declared > MAX_WEBHOOK_BODY_BYTES) {
    return new Response('fail', { status: 413 })
  }
  const raw = await readWebhookBody(req)
  if (!raw.ok) return new Response('fail', { status: 413 })
  const form = new URLSearchParams(raw.payload)
  const params: Record<string, string> = {}
  for (const [key, value] of form.entries()) {
    if (typeof value === 'string') params[key] = value
  }

  const publicKey = process.env.ALIPAY_PUBLIC_KEY
  if (!publicKey || !verifyAlipaySign(params, publicKey)) {
    logger.warn('支付宝通知验签失败', { outTradeNo: params.out_trade_no })
    return new Response('fail', { status: 400 })
  }
  if (params.app_id && params.app_id !== process.env.ALIPAY_APP_ID) {
    logger.warn('支付宝通知 app_id 不匹配', { appId: params.app_id })
    return new Response('fail', { status: 400 })
  }
  if (params.trade_status !== 'TRADE_SUCCESS' && params.trade_status !== 'TRADE_FINISHED') {
    return new Response('success')
  }

  let context: { userId?: string; planId?: string; months?: number } = {}
  try {
    context = JSON.parse(decodeURIComponent(params.passback_params || ''))
  } catch {
    context = {}
  }
  const userId = normalizeBillingUserId(context.userId)
  const planId = context.planId
  const tradeNo = params.trade_no || params.out_trade_no
  if (!userId || !planId || !tradeNo) {
    logger.warn('支付宝通知缺少用户或套餐信息', { outTradeNo: params.out_trade_no })
    return new Response('fail', { status: 400 })
  }
  if (!await userExists(userId)) {
    logger.warn('支付宝通知对应用户不存在', { userId, outTradeNo: params.out_trade_no })
    return new Response('success')
  }
  if (context.months !== undefined && (!Number.isInteger(context.months) || context.months < 1 || context.months > 36)) {
    logger.warn('支付宝通知购买月数异常', { outTradeNo: params.out_trade_no, months: context.months })
    return new Response('fail', { status: 400 })
  }
  const paidAmount = Number(params.total_amount ?? 0)
  if (!Number.isFinite(paidAmount) || paidAmount <= 0) {
    logger.warn('支付宝通知金额异常', { outTradeNo: params.out_trade_no, amount: params.total_amount })
    return new Response('fail', { status: 400 })
  }

  try {
    const result = await applyAlipayPayment({
      userId,
      planId,
      tradeNo,
      outTradeNo: params.out_trade_no,
      paidAt: params.gmt_payment,
      months: Number(context.months ?? 1),
      amount: paidAmount,
    })
    logger.info('支付宝订单已处理', { userId, planId, tradeNo, applied: result.applied })
    return new Response('success')
  } catch (error) {
    logger.error('支付宝通知处理失败', {
      outTradeNo: params.out_trade_no,
      error: error instanceof Error ? error.message : String(error),
    })
    return new Response('fail', { status: 500 })
  }
}
