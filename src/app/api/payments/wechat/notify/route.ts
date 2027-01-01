import { NextRequest, NextResponse } from 'next/server'
import { applyWechatPayment, verifyWechatSignature } from '@/lib/payments'
import { createNamedLogger } from '@/lib/logger'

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
  const body = await req.text()
  const timestamp = req.headers.get('wechatpay-timestamp') || ''
  const nonce = req.headers.get('wechatpay-nonce') || ''
  const signature = req.headers.get('wechatpay-signature') || ''
  const serial = req.headers.get('wechatpay-serial') || ''
  if (!verifyWechatSignature({ timestamp, nonce, body, signature, serial })) {
    logger.warn('微信支付回调验签失败')
    return NextResponse.json({ code: 'FAIL', message: '签名校验失败' }, { status: 400 })
  }

  let payload: { resource?: { ciphertext?: string } }
  try {
    payload = JSON.parse(body) as { resource?: { ciphertext?: string } }
  } catch {
    return NextResponse.json({ code: 'FAIL', message: '报文解析失败' }, { status: 400 })
  }
  if (!payload.resource?.ciphertext) {
    return NextResponse.json({ code: 'FAIL', message: '缺少 resource' }, { status: 400 })
  }
  // 解密需要 APIv3 密钥做 AES-256-GCM；此部署默认由独立网关解密后转发明文资源，
  // 若配置 WECHAT_PAY_API_V3_KEY 则尝试解密。
  let resource: WechatNotifyResource | null = null
  try {
    const crypto = await import('node:crypto')
    const key = Buffer.from(process.env.WECHAT_PAY_API_V3_KEY as string, 'utf8')
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(payload.resource.ciphertext.slice(0, 12), 'base64'))
    decipher.setAuthTag(Buffer.from(payload.resource.ciphertext.slice(-16), 'base64'))
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(payload.resource.ciphertext.slice(12, -16), 'base64')),
      decipher.final(),
    ])
    resource = JSON.parse(decrypted.toString('utf8')) as WechatNotifyResource
  } catch {
    logger.warn('微信支付回调解密失败，请确认 WECHAT_PAY_API_V3_KEY 与密文格式')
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
  const tradeNo = resource.transaction_id || resource.out_trade_no
  if (!context.userId || !context.planId || !tradeNo) {
    return NextResponse.json({ code: 'FAIL', message: '缺少订单信息' }, { status: 400 })
  }

  try {
    const result = await applyWechatPayment({
      userId: context.userId,
      planId: context.planId,
      tradeNo,
      outTradeNo: resource.out_trade_no,
      paidAt: resource.success_time,
      months: Number(context.months ?? 1),
      amount: (resource.amount?.total ?? resource.amount?.payer_total ?? 0) / 100,
    })
    logger.info('微信支付订单已处理', { userId: context.userId, planId: context.planId, tradeNo, applied: result.applied })
    return NextResponse.json({ code: 'SUCCESS', message: '成功' })
  } catch (error) {
    logger.error('微信支付回调处理失败', {
      tradeNo,
      error: error instanceof Error ? error.message : String(error),
    })
    return NextResponse.json({ code: 'FAIL', message: '处理失败' }, { status: 500 })
  }
}
