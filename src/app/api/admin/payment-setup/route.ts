import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { getBillingPlans } from '@/lib/billing'
import { listPaymentChannels } from '@/lib/payments'
import { listInviteCodes } from '@/lib/invites'

export const dynamic = 'force-dynamic'

function envConfigured(...keys: string[]): boolean {
  return keys.every((key) => Boolean(process.env[key]?.trim()))
}

function envMissing(...keys: string[]): string[] {
  return keys.filter((key) => !process.env[key]?.trim())
}

// GET /api/admin/payment-setup — 支付渠道配置状态与所需环境变量清单（只读，不暴露任何密钥值）
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '需要管理员权限' }, { status: 403 })
  }

  const plans = getBillingPlans()
  const hasPaidPlan = plans.some((plan) => (plan.priceCny ?? 0) > 0)
  const hasTrialPlan = plans.some((plan) => (plan.trialDays ?? 0) > 0)
  const hasPurchasablePlan = plans.some(
    (plan) =>
      (plan.priceCny ?? 0) > 0 &&
      (plan.stripePurchasable || plan.alipayPurchasable || plan.wechatPurchasable ||
        Boolean(plan.stripePriceId) || Number(plan.alipayAmount ?? 0) > 0)
  )
  const channels = listPaymentChannels().map((channel) => {
    if (channel.id === 'stripe') {
      const missing = envMissing('STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET')
      return {
        ...channel,
        missing,
        webhookPath: '/api/payments/stripe/webhook',
        readyForSales: channel.enabled && plans.some((plan) => plan.stripePurchasable !== false && Boolean(plan.stripePriceId)),
        hint: missing.length > 0
          ? '配置 STRIPE_SECRET_KEY 与 STRIPE_WEBHOOK_SECRET，并在套餐中配置 stripePriceId'
          : plans.some((plan) => plan.stripePurchasable !== false && Boolean(plan.stripePriceId))
            ? '已就绪'
            : '至少为一个套餐配置 stripePriceId 后即可售卖',
      }
    }
    if (channel.id === 'alipay') {
      const missing = envMissing('ALIPAY_APP_ID', 'ALIPAY_PRIVATE_KEY', 'ALIPAY_PUBLIC_KEY')
      return {
        ...channel,
        missing,
        webhookPath: '/api/payments/alipay/notify',
        readyForSales: channel.enabled && plans.some((plan) => plan.alipayPurchasable !== false && Number(plan.alipayAmount ?? plan.priceCny ?? 0) > 0),
        hint: missing.length > 0
          ? '配置 ALIPAY_APP_ID / ALIPAY_PRIVATE_KEY / ALIPAY_PUBLIC_KEY，并将回调地址设为 ALIPAY_NOTIFY_URL'
          : '已就绪，套餐需设置 alipayPurchasable 与 alipayAmount / priceCny',
      }
    }
    if (channel.id === 'wechat') {
      const missing = envMissing(
        'WECHAT_PAY_APP_ID',
        'WECHAT_PAY_MCH_ID',
        'WECHAT_PAY_API_V3_KEY',
        'WECHAT_PAY_PRIVATE_KEY',
        'WECHAT_PAY_CERT_SERIAL',
        'WECHAT_PAY_PUBLIC_KEY'
      )
      return {
        ...channel,
        missing,
        webhookPath: '/api/payments/wechat/notify',
        readyForSales: channel.enabled && plans.some((plan) => plan.wechatPurchasable !== false && Number(plan.alipayAmount ?? plan.priceCny ?? 0) > 0),
        hint: missing.length > 0
          ? '配置微信支付 v3 商户证书/密钥，并将回调地址设为 WECHAT_PAY_NOTIFY_URL'
          : '已就绪，套餐需设置 wechatPurchasable 与 alipayAmount / priceCny',
      }
    }
    return {
      ...channel,
      missing: [] as string[],
      webhookPath: '',
        readyForSales: false,
      hint: plans.length > 0 ? '收到转账后由管理员调整用户套餐' : '先配置 BILLING_PLANS',
    }
  })

  const registrationEnabled = process.env.ALLOW_SELF_REGISTRATION === 'true'
  const requiresInvite = process.env.REGISTRATION_REQUIRE_INVITE !== 'false'
  const activeInvites = registrationEnabled && requiresInvite
    ? (await listInviteCodes().catch(() => [])).filter((invite) =>
        !invite.disabled &&
        invite.usedCount < invite.maxUses &&
        (!invite.expiresAt || new Date(invite.expiresAt).getTime() > Date.now())
      ).length
    : 0
  const canRegisterVisitors = registrationEnabled && (!requiresInvite || activeInvites > 0)
  const canCollectOnline = channels.some((c) => c.id !== 'manual' && c.readyForSales)

  return NextResponse.json({
    plansConfigured: hasPaidPlan,
    planCount: plans.length,
    appUrlConfigured: envConfigured('APP_URL'),
    channels,
    checklist: [
      { key: 'plans', label: '配置 BILLING_PLANS 付费套餐', done: hasPurchasablePlan },
      { key: 'channel', label: '至少启用一个支付渠道（或人工转账开通）', done: channels.some((c) => c.readyForSales) || plans.length > 0 },
      { key: 'notify', label: '支付回调地址公网可达', done: envConfigured('ALIPAY_NOTIFY_URL') || envConfigured('WECHAT_PAY_NOTIFY_URL') || envConfigured('APP_URL') },
      {
        key: 'registration',
        label: requiresInvite
          ? '开启自助注册并准备可用邀请码'
          : '开启自助注册（免邀请码）',
        done: canRegisterVisitors,
      },
      { key: 'trial', label: '配置套餐试用天数（可选，提升转化）', done: hasTrialPlan },
    ],
    salesReadiness: {
      canPublishPricing: hasPurchasablePlan,
      canCollectOnline,
      canConvertVisitors: canRegisterVisitors,
      canConvertToPaid: canRegisterVisitors && hasPurchasablePlan && canCollectOnline,
      activeInvites,
      requiresInvite,
    },
  })
}
