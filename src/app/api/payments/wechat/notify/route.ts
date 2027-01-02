import { NextRequest, NextResponse } from 'next/server'
import { applyWechatPayment, verifyWechatSignature } from '@/lib/payments'
import { createNamedLogger } from '@/lib/logger'
import { readWebhookBody } from '@/lib/webhook-body'
import { normalizeBillingUserId, userExists } from '@/lib/billing-user'

export const dynamic = 'force-dynamic'

const logger = createNamedLogger('wechat-notify')

interface WechatNotifyResource {
  out_trade_no?: string
  transaction_id?: string
  trade_state?: string
  success_time?: string
  attach?: string
  amount?: { total?: number; payer_total?: number }
}

// POST /api/payments/wechat/notify — 微信支付回调（验签 + 幂等开通）
export async function POST(req: NextRequest) {
  const raw = await readWebhookBody(req)
  if (!raw.ok) return NextResponse.json({ code: 'FAIL', message: '请求体过大' }, { status: 413 })
  const body = raw.payload
  const timestamp = req.headers.get('wechatpay-timestamp') || ''
  const nonce = req.headers.get('wechatpay-nonce') || ''
  const signature = req.headers.get('wechatpay-signature') || ''
  const serial = req.headers.get('wechatpay-serial') || ''
  if (!verifyWechatSignature({ timestamp, nonce, body, signature, serial })) {
    logger.warn('微信支付回调验签失败')
    return NextResponse.json({ code: 'FAIL', message: '签名校验失败' }, { status: 400 })
  }

  let payload: {
    resource?: {
      ciphertext?: string | {
        ciphertext?: string
        nonce?: string
        associated_data?: string
      }
    }
  }
  try {
    payload = JSON.parse(body) as typeof payload
  } catch {
    return NextResponse.json({ code: 'FAIL', message: '报文解析失败' }, { status: 400 })
  }
  const encrypted = payload.resource?.ciphertext
  if (!encrypted) {
    return NextResponse.json({ code: 'FAIL', message: '缺少 resource' }, { status: 400 })
  }
  let resource: WechatNotifyResource | null = null
  try {
    const crypto = await import('node:crypto')
    const key = Buffer.from(process.env.WECHAT_PAY_API_V3_KEY as string, 'utf8')
    const cipherText =
      typeof encrypted === 'string'
        ? encrypted
        : (encrypted.ciphertext || '')
    const wechatNonce =
      typeof encrypted === 'string'
        ? ''
        : (encrypted.nonce || '')
    const wechatAad =
      typeof encrypted === 'string'
        ? 'transaction'
        : (encrypted.associated_data || 'transaction')
    if (!cipherText || cipherText.length < 28) {
      throw new Error('invalid ciphertext')
    }
    const rawCipher = Buffer.from(cipherText, 'base64')
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(wechatNonce, 'base64'))
    decipher.setAuthTag(rawCipher.subarray(-16))
    decipher.setAAD(Buffer.from(wechatAad, 'utf8'))
    const decrypted = Buffer.concat([
      decipher.update(rawCipher.subarray(0, -16)),
      decipher.final(),
    ])
    resource = JSON.parse(decrypted.toString('utf8')) as WechatNotifyResource
    } catch {
    logger.warn('微信支付回调解密失败，请确认 WECHAT_PAY_API_V3_KEY、nonce 与 associated_data')
    return NextResponse.json({ code: 'FAIL', message: '解密失败' }, { status: 400 })
  }
  if (!resource) return NextResponse.json({ code: 'FAIL', message: '解密失败' }, { status: 400 })
  if (resource.trade_state !== 'SUCCESS') return NextResponse.json({ code: 'SUCCESS', message: '成功' })

  let context: { userId?: string; planId?: string; months?: number } = {}
  try {
    context = JSON.parse(resource.attach || '')
  } catch {
    context = {}
  }
  const userId = normalizeBillingUserId(context.userId)
  const tradeNo = resource.transaction_id || resource.out_trade_no
  if (!userId || typeof context.planId !== 'string' || !context.planId || !tradeNo) {
    return NextResponse.json({ code: 'FAIL', message: '缺少订单信息' }, { status: 400 })
  }
  if (!await userExists(userId)) {
    logger.warn('微信支付回调对应用户不存在', { userId, tradeNo })
    return NextResponse.json({ code: 'SUCCESS', message: '成功' })
  }
  if (context.months !== undefined && (!Number.isInteger(context.months) || context.months < 1 || context.months > 36)) {
    return NextResponse.json({ code: 'FAIL', message: '购买月数异常' }, { status: 400 })
  }
  const paidAmount = (resource.amount?.total ?? resource.amount?.payer_total ?? 0) / 100
  if (!Number.isFinite(paidAmount) || paidAmount <= 0) {
    return NextResponse.json({ code: 'FAIL', message: '支付金额异常' }, { status: 400 })
  }

  try {
    const result = await applyWechatPayment({
      userId,
      planId: context.planId,
      tradeNo,
      outTradeNo: resource.out_trade_no,
      paidAt: resource.success_time,
      months: Number(context.months ?? 1),
      amount: paidAmount,
    })
    logger.info('微信支付订单已处理', { userId, planId: context.planId, tradeNo, applied: result.applied })
    return NextResponse.json({ code: 'SUCCESS', message: '成功' })
  } catch (error) {
    logger.error('微信支付回调处理失败', {
      tradeNo,
      error: error instanceof Error ? error.message : String(error),
    })
    return NextResponse.json({ code: 'FAIL', message: '处理失败' }, { status: 500 })
  }
}
