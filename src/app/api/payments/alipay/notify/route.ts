import { NextRequest } from 'next/server'
import { applyAlipayPayment, isAlipayEnabled, verifyAlipaySign } from '@/lib/payments'
import { createNamedLogger } from '@/lib/logger'

export const dynamic = 'force-dynamic'

const logger = createNamedLogger('alipay-notify')

// POST /api/payments/alipay/notify — 支付宝异步通知（验签 + 幂等开通）
export async function POST(req: NextRequest) {
  if (!isAlipayEnabled()) {
    return new Response('fail', { status: 503 })
  }
  const form = await req.formData()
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
  const userId = context.userId
  const planId = context.planId
  const tradeNo = params.trade_no || params.out_trade_no
  if (!userId || !planId || !tradeNo) {
    logger.warn('支付宝通知缺少用户或套餐信息', { outTradeNo: params.out_trade_no })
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
      amount: Number(params.total_amount ?? 0),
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
