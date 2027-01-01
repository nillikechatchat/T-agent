'use client'

import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, ArrowUpRight, Ban, CheckCircle2, Download, ExternalLink, FileText, RefreshCw, RotateCcw, Sparkles, Tag, Wallet } from 'lucide-react'
import { Receipt } from 'lucide-react'
import { api } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { toast } from 'sonner'
import { useCurrentUser } from '@/lib/use-current-user-role'

interface BillingPlan {
  id: string
  name: string
  dailyTokenLimit: number
  dailyCostLimit: number
  monthlyTokenLimit: number
  priceCny?: number
  purchasable?: boolean
  stripePurchasable?: boolean
  alipayPurchasable?: boolean
  wechatPurchasable?: boolean
  alipayAmount?: number
  trialDays?: number
}

interface PaymentRecord {
  id: string
  provider: string
  userId: string
  planId: string
  amount: number
  tradeNo: string
  status: string
  createdAt: string
  note?: string
}

interface InvoiceRecord {
  id: string
  paymentId: string
  tradeNo: string
  amount: number
  titleType: 'personal' | 'company'
  title: string
  taxNo?: string
  email: string
  status: 'pending' | 'issued' | 'rejected'
  note?: string
  createdAt: string
  issuedAt?: string
}

interface BillingSummary {
  plan: BillingPlan | null
  month: string
  runs: number
  inputTokens: number
  outputTokens: number
  totalTokens: number
  cost: number
  daily: Array<{ date: string; runs: number; tokens: number; cost: number }>
  generatedAt: string
}

interface TrialStatus {
  used: boolean
  eligible: boolean
  planId: string | null
  days: number
}

interface SubscriptionRecord {
  planId: string
  status: string
  currentPeriodEnd: string | null
  cancelAtPeriodEnd?: boolean
  canceledAt?: string | null
  updatedAt: string
}

interface BillingAlert {
  id: string
  provider: 'stripe'
  type: 'payment_failed'
  userId: string
  subscriptionId: string
  invoiceId?: string
  amount?: number
  message: string
  status: 'open' | 'resolved'
  createdAt: string
  updatedAt: string
  resolvedAt?: string
}

interface PromoRedemption {
  code: string
  userId: string
  planId?: string
  redeemedAt: string
}

interface PromoPreview {
  promo: {
    code: string
    type: 'percent' | 'fixed'
    value: number
    planId?: string
  }
  discount: { discountCny: number; finalCny: number }
}

function formatLimit(value: number): string {
  if (value <= 0) return '不限'
  return value.toLocaleString()
}

export function BillingSection() {
  const [summary, setSummary] = useState<BillingSummary | null>(null)
  const [plans, setPlans] = useState<BillingPlan[]>([])
  const [subscription, setSubscription] = useState<SubscriptionRecord | null>(null)
  const [billingAlerts, setBillingAlerts] = useState<BillingAlert[]>([])
  const [promoCode, setPromoCode] = useState('')
  const [promoPreview, setPromoPreview] = useState<PromoPreview | null>(null)
  const [promoRedemptions, setPromoRedemptions] = useState<PromoRedemption[]>([])
  const [promoBusy, setPromoBusy] = useState(false)
  const [paymentsEnabled, setPaymentsEnabled] = useState(false)
  const [canManageStripeBilling, setCanManageStripeBilling] = useState(false)
  const [alipayEnabled, setAlipayEnabled] = useState(false)
  const [wechatEnabled, setWechatEnabled] = useState(false)
  const hasPaymentChannel = paymentsEnabled || alipayEnabled || wechatEnabled
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [trial, setTrial] = useState<TrialStatus | null>(null)
  const [busyPlan, setBusyPlan] = useState('')
  const [qrDialog, setQrDialog] = useState<{
    planName: string
    amount: number
    qrImage: string
    outTradeNo: string
    provider: 'alipay' | 'wechat'
  } | null>(null)
  const [qrPaymentStatus, setQrPaymentStatus] = useState<'pending' | 'paid' | 'expired' | 'closed'>('pending')
  const [qrRefreshing, setQrRefreshing] = useState(false)
  const [qrCheckError, setQrCheckError] = useState('')
  const currentUser = useCurrentUser()
  const isAdmin = currentUser?.role === 'admin'
  const [payments, setPayments] = useState<PaymentRecord[]>([])
  const [myPayments, setMyPayments] = useState<PaymentRecord[]>([])
  const [myTotalPaid, setMyTotalPaid] = useState(0)
  const [updatingPayment, setUpdatingPayment] = useState('')
  const [cancelingSubscription, setCancelingSubscription] = useState(false)
  const [reactivatingSubscription, setReactivatingSubscription] = useState(false)
  const [portalBusy, setPortalBusy] = useState(false)
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([])
  const [invoicePayment, setInvoicePayment] = useState<PaymentRecord | null>(null)
  const [invoiceForm, setInvoiceForm] = useState({
    titleType: 'personal',
    title: '',
    taxNo: '',
    email: '',
  })
  const [submittingInvoice, setSubmittingInvoice] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const data = await api<{
        summary: BillingSummary
        plans: BillingPlan[]
        subscription?: SubscriptionRecord | null
        billingAlerts?: BillingAlert[]
        paymentsEnabled?: boolean
        canManageStripeBilling?: boolean
        channels?: Array<{ id: string; enabled: boolean }>
        trial?: TrialStatus
      }>('/api/billing')
      setSummary(data.summary)
      setPlans(data.plans || [])
      setSubscription(data.subscription ?? null)
      setBillingAlerts(data.billingAlerts ?? [])
      setPaymentsEnabled(Boolean(data.paymentsEnabled))
      setCanManageStripeBilling(Boolean(data.canManageStripeBilling))
      setAlipayEnabled(Boolean(data.channels?.find((c) => c.id === 'alipay')?.enabled))
      setWechatEnabled(Boolean(data.channels?.find((c) => c.id === 'wechat')?.enabled))
      setTrial(data.trial ?? null)
    } catch (e) {
      setError((e as Error).message || '加载账单失败')
    } finally {
      setLoading(false)
    }
  }, [])

  const loadPayments = useCallback(async () => {
    if (!isAdmin) return
    try {
      const data = await api<{ payments: PaymentRecord[] }>('/api/admin/payments?limit=20')
      setPayments(data.payments || [])
    } catch {
      setPayments([])
    }
  }, [isAdmin])

  const loadMyPayments = useCallback(async () => {
    try {
      const data = await api<{
        payments: PaymentRecord[]
        summary?: { totalPaid?: number }
      }>('/api/billing/payments?limit=20')
      setMyPayments(data.payments || [])
      setMyTotalPaid(Number(data.summary?.totalPaid ?? 0))
    } catch {
      setMyPayments([])
    }
  }, [])

  const loadMyInvoices = useCallback(async () => {
    try {
      const data = await api<{ invoices: InvoiceRecord[] }>('/api/billing/invoices')
      setInvoices(data.invoices || [])
    } catch {
      setInvoices([])
    }
  }, [])

  const loadPromoRedemptions = useCallback(async () => {
    try {
      const data = await api<{ redemptions: PromoRedemption[] }>('/api/billing/promo')
      setPromoRedemptions(data.redemptions || [])
    } catch {
      setPromoRedemptions([])
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    void loadPayments()
  }, [loadPayments])

  useEffect(() => {
    void loadMyPayments()
  }, [loadMyPayments])

  useEffect(() => {
    void loadMyInvoices()
  }, [loadMyInvoices])

  useEffect(() => {
    void loadPromoRedemptions()
  }, [loadPromoRedemptions])

  useEffect(() => {
    const status = new URLSearchParams(window.location.search).get('billing')
    if (status === 'success') {
      toast.success('支付完成，套餐已更新')
      void load()
      void loadMyPayments()
      window.history.replaceState({}, '', '/')
    } else if (status === 'cancel') {
      toast.info('已取消支付')
      window.history.replaceState({}, '', '/')
    }
  }, [load, loadMyPayments])

  const currentPlan = summary?.plan
  const trialPlan = plans.find((plan) => plan.id === trial?.planId)
  const isTrialing = subscription?.status === 'trialing'

  const subscribe = async (planId: string) => {
    setBusyPlan(planId)
    setError('')
    try {
      const data = await api<{ url?: string }>('/api/payments/stripe/checkout', {
        method: 'POST',
        body: JSON.stringify({ planId, promoCode: promoPreview?.promo.code || undefined }),
      })
      if (data.url) window.location.assign(data.url)
    } catch (e) {
      setError((e as Error).message || '创建支付会话失败')
    } finally {
      setBusyPlan('')
    }
  }

  const payWithAlipay = async (plan: BillingPlan) => {
    setBusyPlan(plan.id)
    setError('')
    try {
      const data = await api<{ qrCode?: string; outTradeNo?: string; amount?: number }>(
        '/api/payments/alipay/checkout',
        { method: 'POST', body: JSON.stringify({ planId: plan.id, months: 1 }) }
      )
      if (!data.qrCode) throw new Error('未返回支付二维码')
      const QRCode = (await import('qrcode')).default
      const qrImage = await QRCode.toDataURL(data.qrCode, { width: 240, margin: 1 })
      setQrPaymentStatus('pending')
      setQrDialog({
        planName: plan.name,
        amount: data.amount ?? 0,
        qrImage,
        outTradeNo: data.outTradeNo ?? '',
        provider: 'alipay',
      })
    } catch (e) {
      setError((e as Error).message || '创建支付宝订单失败')
    } finally {
      setBusyPlan('')
    }
  }

  const payWithWechat = async (plan: BillingPlan) => {
    setBusyPlan(plan.id)
    setError('')
    try {
      const data = await api<{ codeUrl?: string; outTradeNo?: string; amount?: number }>(
        '/api/payments/wechat/checkout',
        { method: 'POST', body: JSON.stringify({ planId: plan.id, months: 1 }) }
      )
      if (!data.codeUrl) throw new Error('未返回支付二维码')
      const QRCode = (await import('qrcode')).default
      const qrImage = await QRCode.toDataURL(data.codeUrl, { width: 240, margin: 1 })
      setQrPaymentStatus('pending')
      setQrDialog({
        planName: plan.name,
        amount: data.amount ?? 0,
        qrImage,
        outTradeNo: data.outTradeNo ?? '',
        provider: 'wechat',
      })
    } catch (e) {
      setError((e as Error).message || '创建微信订单失败')
    } finally {
      setBusyPlan('')
    }
  }

  const startTrial = async (plan: BillingPlan) => {
    setBusyPlan(plan.id)
    setError('')
    try {
      await api('/api/billing/trial', { method: 'POST', body: JSON.stringify({ planId: plan.id }) })
      toast.success(`已开启 ${plan.name} 试用`)
      await load()
      await loadMyPayments()
    } catch (e) {
      setError((e as Error).message || '开启试用失败')
    } finally {
      setBusyPlan('')
    }
  }

  const checkQrPayment = useCallback(async (outTradeNo: string, manual = false) => {
    if (manual) setQrRefreshing(true)
    setQrCheckError('')
    try {
      const data = await api<{ order?: { status?: string } }>(
        `/api/billing/payments/status?outTradeNo=${encodeURIComponent(outTradeNo)}`
      )
      const status = data.order?.status
      if (status === 'paid') {
        setQrPaymentStatus('paid')
        setQrDialog(null)
        toast.success('支付成功，套餐已开通')
        await Promise.all([load(), loadMyPayments(), loadMyInvoices()])
        return
      }
      if (status === 'expired' || status === 'closed') {
        setQrPaymentStatus(status)
        return
      }
      setQrPaymentStatus('pending')
    } catch (e) {
      setQrCheckError((e as Error).message || '暂时无法确认支付状态，请稍后重试')
      if (manual) {
        toast.error('查询支付状态失败', { description: (e as Error).message })
      }
    } finally {
      if (manual) setQrRefreshing(false)
    }
  }, [load, loadMyPayments, loadMyInvoices])

  useEffect(() => {
    if (!qrDialog || qrPaymentStatus !== 'pending') return
    let cancelled = false
    const poll = async () => {
      if (cancelled) return
      await checkQrPayment(qrDialog.outTradeNo)
    }
    void poll()
    const timer = setInterval(() => void poll(), 3000)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [qrDialog, qrPaymentStatus, checkQrPayment])

  const markPayment = async (payment: PaymentRecord, status: 'paid' | 'refunded' | 'closed') => {
    setUpdatingPayment(payment.id)
    setError('')
    try {
      await api('/api/admin/payments', {
        method: 'PATCH',
        body: JSON.stringify({ id: payment.id, status }),
      })
      toast.success(status === 'refunded' ? '已标记退款' : status === 'closed' ? '已关闭订单' : '已标记已支付')
      await loadPayments()
    } catch (e) {
      setError((e as Error).message || '更新订单状态失败')
    } finally {
      setUpdatingPayment('')
    }
  }

  const cancelSubscription = async () => {
    setCancelingSubscription(true)
    setError('')
    try {
      await api('/api/billing/cancel', { method: 'POST' })
      toast.success('已设置周期末取消，当前周期内仍可使用')
      await load()
      await loadMyPayments()
    } catch (e) {
      setError((e as Error).message || '取消订阅失败')
    } finally {
      setCancelingSubscription(false)
    }
  }

  const reactivateSubscription = async () => {
    setReactivatingSubscription(true)
    setError('')
    try {
      await api('/api/billing/reactivate', { method: 'POST' })
      toast.success('已恢复自动续费')
      await load()
    } catch (e) {
      setError((e as Error).message || '恢复订阅失败')
    } finally {
      setReactivatingSubscription(false)
    }
  }

  const openStripePortal = async () => {
    setPortalBusy(true)
    setError('')
    try {
      const data = await api<{ url?: string }>('/api/billing/portal', { method: 'POST' })
      if (!data.url) throw new Error('Stripe 未返回客户门户地址')
      window.location.assign(data.url)
    } catch (e) {
      setError((e as Error).message || '打开 Stripe 客户门户失败')
    } finally {
      setPortalBusy(false)
    }
  }

  const checkPromo = async () => {
    const code = promoCode.trim()
    if (!code) return
    setPromoBusy(true)
    setError('')
    try {
      const data = await api<PromoPreview>('/api/billing/promo', {
        method: 'POST',
        body: JSON.stringify({ code }),
      })
      setPromoPreview(data)
      toast.success(`优惠码 ${data.promo.code} 可用`)
    } catch (e) {
      setPromoPreview(null)
      setError((e as Error).message || '优惠码校验失败')
    } finally {
      setPromoBusy(false)
    }
  }

  const redeemPromo = async () => {
    const code = promoCode.trim()
    if (!code) return
    setPromoBusy(true)
    setError('')
    try {
      await api('/api/billing/promo', {
        method: 'POST',
        body: JSON.stringify({ code, redeem: true }),
      })
      toast.success(`优惠码 ${code.toUpperCase()} 已兑换`)
      setPromoCode('')
      setPromoPreview(null)
      await loadPromoRedemptions()
    } catch (e) {
      setError((e as Error).message || '兑换优惠码失败')
    } finally {
      setPromoBusy(false)
    }
  }

  const openInvoiceDialog = (payment: PaymentRecord) => {
    setInvoicePayment(payment)
    setInvoiceForm({ titleType: 'personal', title: '', taxNo: '', email: '' })
  }

  const submitInvoice = async () => {
    if (!invoicePayment) return
    setSubmittingInvoice(true)
    try {
      await api('/api/billing/invoices', {
        method: 'POST',
        body: JSON.stringify({ paymentId: invoicePayment.id, ...invoiceForm }),
      })
      toast.success('开票申请已提交')
      setInvoicePayment(null)
      await loadMyInvoices()
    } catch (e) {
      toast.error('提交开票申请失败', { description: (e as Error).message })
    } finally {
      setSubmittingInvoice(false)
    }
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <span className="flex h-6 w-6 items-center justify-center rounded bg-sky-500/15 text-sky-600 dark:text-sky-400">
                <Wallet className="h-3.5 w-3.5" />
              </span>
              套餐与用量账单
            </CardTitle>
            <CardDescription className="mt-1 text-xs">
              当前套餐限制与当月 token / 费用用量，可导出 CSV 用于对账
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
              <RefreshCw className={loading ? 'h-3.5 w-3.5 animate-spin' : 'h-3.5 w-3.5'} />
              刷新
            </Button>
            <Button variant="outline" size="sm" asChild>
              <a href="/api/billing/export" download>
                <Download className="h-3.5 w-3.5" />
                导出 CSV
              </a>
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && (
          <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        {billingAlerts.length > 0 && (
          <div className="space-y-2">
            {billingAlerts.map((alert) => (
              <div
                key={alert.id}
                className="flex flex-col gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 items-start gap-2.5">
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-rose-500/15 text-rose-600 dark:text-rose-300">
                    <AlertTriangle className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-rose-700 dark:text-rose-200">
                      订阅续费扣款失败
                      {typeof alert.amount === 'number' && alert.amount > 0 ? ` · ¥${alert.amount.toFixed(2)}` : ''}
                    </div>
                    <div className="mt-1 text-[11px] leading-relaxed text-rose-700/80 dark:text-rose-200/80">
                      {alert.message}，请尽快更新支付方式以避免服务中断。
                    </div>
                  </div>
                </div>
                {canManageStripeBilling ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className="shrink-0 border-rose-500/30 bg-background/70"
                    disabled={portalBusy}
                    onClick={() => void openStripePortal()}
                  >
                    {portalBusy ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <ExternalLink className="h-3.5 w-3.5" />}
                    更新支付方式
                  </Button>
                ) : (
                  <span className="shrink-0 text-[11px] text-rose-700/80 dark:text-rose-200/80">
                    等待支付回调或联系管理员
                  </span>
                )}
              </div>
            ))}
          </div>
        )}

        <div className="rounded-xl border border-border/60 bg-muted/20 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-medium">
              <Tag className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
              优惠码
              {promoPreview && (
                <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                  {promoPreview.promo.type === 'percent'
                    ? `${promoPreview.promo.value}% OFF`
                    : `¥${promoPreview.discount.discountCny.toFixed(2)} OFF`}
                  {promoPreview.discount.finalCny > 0 ? ` · 实付 ¥${promoPreview.discount.finalCny.toFixed(2)}` : ''}
                </span>
              )}
            </div>
            <span className="text-[11px] text-muted-foreground">
              百分比与固定金额折扣均可在 Stripe 结算直接生效，每码限兑一次
            </span>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <Input
              className="h-8 w-44 text-xs uppercase"
              value={promoCode}
              onChange={(event) => {
                setPromoCode(event.target.value.toUpperCase())
                setPromoPreview(null)
              }}
              placeholder="输入优惠码"
            />
            <Button size="sm" variant="outline" disabled={promoBusy || !promoCode.trim()} onClick={() => void checkPromo()}>
              校验
            </Button>
            <Button size="sm" variant="outline" disabled={promoBusy || !promoCode.trim()} onClick={() => void redeemPromo()}>
              兑换
            </Button>
          </div>
          {promoRedemptions.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {promoRedemptions.slice(0, 6).map((item) => (
                <span key={item.code} className="rounded bg-background px-2 py-0.5 text-[10px] text-muted-foreground">
                  已兑换 {item.code}
                </span>
              ))}
            </div>
          )}
        </div>

        {!error && summary && (
          <>
            {trial?.eligible && trialPlan && trial.days > 0 && (
              <div className="relative overflow-hidden rounded-xl border border-emerald-500/30 bg-gradient-to-r from-emerald-500/12 via-teal-500/8 to-background p-4">
                <div className="pointer-events-none absolute -right-8 -top-10 h-28 w-28 rounded-full bg-emerald-500/10 blur-2xl" />
                <div className="relative flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-sm">
                      <Sparkles className="h-5 w-5" />
                    </span>
                    <div>
                      <div className="text-sm font-semibold">免费试用「{trialPlan.name}」{trial.days} 天</div>
                      <div className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                        解锁更高额度、工具调用与 Personal Agent 主动推进。每个账号可试用一次，无需绑定支付方式。
                      </div>
                    </div>
                  </div>
                  <Button
                    size="sm"
                    className="shrink-0 bg-gradient-to-r from-emerald-600 to-teal-600 text-white"
                    disabled={busyPlan === trialPlan.id}
                    onClick={() => void startTrial(trialPlan)}
                  >
                    {busyPlan === trialPlan.id ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : '立即免费试用'}
                    <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            )}

            {isTrialing && (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-800 dark:text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>
                  正在试用「{currentPlan?.name || subscription?.planId}」，
                  {subscription?.currentPeriodEnd
                    ? `将于 ${new Date(subscription.currentPeriodEnd).toLocaleDateString()} 结束`
                    : '到期后自动回到默认套餐'}
                  。可随时选择下方套餐正式升级。
                </span>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-border/60 bg-muted/20 p-3">
                <div className="text-[11px] text-muted-foreground">当前套餐</div>
                <div className="mt-1 text-lg font-semibold">
                  {currentPlan ? currentPlan.name : '未配置套餐'}
                </div>
                <div className="mt-1 text-[11px] text-muted-foreground">
                  {currentPlan
                    ? `每日 ${formatLimit(currentPlan.dailyTokenLimit)} token · 每日费用 ${currentPlan.dailyCostLimit > 0 ? `¥${currentPlan.dailyCostLimit}` : '不限'} · 每月 ${formatLimit(currentPlan.monthlyTokenLimit)} token`
                    : '由全局用量配额控制'}
                </div>
              </div>
              <div className="rounded-xl border border-border/60 bg-muted/20 p-3">
                <div className="text-[11px] text-muted-foreground">{summary.month} 用量</div>
                <div className="mt-1 text-lg font-semibold">
                  {summary.totalTokens.toLocaleString()}
                  <span className="ml-1 text-xs font-normal text-muted-foreground">token</span>
                </div>
                <div className="mt-1 text-[11px] text-muted-foreground">
                  输入 {summary.inputTokens.toLocaleString()} · 输出 {summary.outputTokens.toLocaleString()}
                </div>
              </div>
              <div className="rounded-xl border border-border/60 bg-muted/20 p-3">
                <div className="text-[11px] text-muted-foreground">{summary.month} 费用</div>
                <div className="mt-1 text-lg font-semibold">¥{summary.cost.toFixed(4)}</div>
                <div className="mt-1 text-[11px] text-muted-foreground">
                  共 {summary.runs} 次运行
                </div>
              </div>
            </div>

            {summary.daily.length > 0 && (
              <div className="overflow-hidden rounded-xl border border-border/60">
                <table className="w-full text-xs">
                  <thead className="bg-muted/40 text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 text-left font-medium">日期</th>
                      <th className="px-3 py-2 text-right font-medium">运行次数</th>
                      <th className="px-3 py-2 text-right font-medium">token</th>
                      <th className="px-3 py-2 text-right font-medium">费用</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.daily.map((row) => (
                      <tr key={row.date} className="border-t border-border/50">
                        <td className="px-3 py-2">{row.date}</td>
                        <td className="px-3 py-2 text-right">{row.runs}</td>
                        <td className="px-3 py-2 text-right">{row.tokens.toLocaleString()}</td>
                        <td className="px-3 py-2 text-right">¥{row.cost.toFixed(4)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {summary.daily.length === 0 && (
              <div className="rounded-xl border border-dashed border-border/60 px-3 py-6 text-center text-xs text-muted-foreground">
                本月暂无用量记录
              </div>
            )}

            {plans.length > 0 && (
              !hasPaymentChannel && (
                <div className="rounded-xl border border-amber-500/25 bg-amber-500/8 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-300">
                  当前部署尚未启用在线支付渠道；可先体验或申请试用，正式升级请联系管理员手动开通，或在「设置 → 支付上线向导」完成支付配置。
                </div>
              )
            )}
            {plans.length > 0 && (
              <div className="grid gap-3 sm:grid-cols-2">
                {plans.map((plan) => (
                  <div
                    key={plan.id}
                    className={
                      plan.id === currentPlan?.id
                        ? 'rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3'
                        : 'rounded-xl border border-border p-3'
                    }
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold">{plan.name}</span>
                      {plan.id === currentPlan?.id && (
                        <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] text-emerald-700 dark:text-emerald-300">
                          当前套餐
                        </span>
                      )}
                    </div>
                    <div className="mt-1 text-[11px] text-muted-foreground">
                      每日 {formatLimit(plan.dailyTokenLimit)} token · 每日费用 {plan.dailyCostLimit > 0 ? `¥${plan.dailyCostLimit}` : '不限'} · 每月 {formatLimit(plan.monthlyTokenLimit)} token
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold">
                        {plan.priceCny && plan.priceCny > 0 ? `¥${plan.priceCny}/月` : '免费'}
                      </span>
                      {plan.id !== currentPlan?.id && (
                        <div className="flex items-center gap-1.5">
                          {(plan.trialDays ?? 0) > 0 && (trial?.eligible ?? true) && !trial?.used && !isTrialing && (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busyPlan === plan.id}
                              onClick={() => void startTrial(plan)}
                            >
                              试用 {plan.trialDays} 天
                            </Button>
                          )}
                          {paymentsEnabled && plan.stripePurchasable !== false && plan.purchasable && (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busyPlan === plan.id}
                              onClick={() => void subscribe(plan.id)}
                            >
                              {busyPlan === plan.id ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : 'Stripe'}
                            </Button>
                          )}
                          {alipayEnabled && plan.alipayPurchasable && (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busyPlan === plan.id}
                              onClick={() => void payWithAlipay(plan)}
                            >
                              {busyPlan === plan.id ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : '支付宝'}
                            </Button>
                          )}
                          {wechatEnabled && plan.wechatPurchasable && (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busyPlan === plan.id}
                              onClick={() => void payWithWechat(plan)}
                            >
                              {busyPlan === plan.id ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : '微信'}
                            </Button>
                          )}
                          {!hasPaymentChannel && plan.purchasable && (plan.priceCny ?? 0) > 0 && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                toast.info('联系管理员开通', {
                                  description: isAdmin
                                    ? '可在「设置 → 支付上线向导」配置 Stripe / 支付宝 / 微信支付，或手动为用户开通套餐。'
                                    : '当前部署尚未启用在线支付，请联系管理员为你手动开通该套餐。',
                                })
                              }
                            >
                              联系开通
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {subscription && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 bg-muted/20 px-3 py-2 text-[11px] text-muted-foreground">
                <span>
                  订阅状态：{subscription.status}
                  {subscription.currentPeriodEnd
                    ? ` · 当前周期至 ${new Date(subscription.currentPeriodEnd).toLocaleDateString()}`
                    : ''}
                  {subscription.cancelAtPeriodEnd ? ' · 已设置周期末取消，不再自动续费' : ''}
                </span>
                {canManageStripeBilling && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={portalBusy}
                    onClick={() => void openStripePortal()}
                  >
                    {portalBusy ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <ExternalLink className="h-3.5 w-3.5" />}
                    管理支付方式
                  </Button>
                )}
                {(subscription.status === 'active' || subscription.status === 'trialing') && !subscription.cancelAtPeriodEnd && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={cancelingSubscription}
                    onClick={() => void cancelSubscription()}
                  >
                    {cancelingSubscription ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : '周期末取消'}
                  </Button>
                )}
                {(subscription.status === 'active' || subscription.status === 'trialing') && subscription.cancelAtPeriodEnd && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={reactivatingSubscription}
                    onClick={() => void reactivateSubscription()}
                  >
                    {reactivatingSubscription ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : '恢复续费'}
                  </Button>
                )}
              </div>
            )}

            {myPayments.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-medium">我的支付订单</div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-muted-foreground">累计支付 ¥{myTotalPaid.toFixed(2)}</span>
                    <Button size="sm" variant="outline" asChild>
                      <a href="/api/billing/payments/export" download>
                        <Download className="h-3.5 w-3.5" /> 导出订单
                      </a>
                    </Button>
                  </div>
                </div>
                <div className="overflow-hidden rounded-lg border border-border/60">
                  {myPayments.map((payment, index) => (
                    <div
                      key={payment.id}
                      className={
                        index === 0
                          ? 'flex items-center justify-between gap-2 px-3 py-2 text-[11px]'
                          : 'flex items-center justify-between gap-2 border-t border-border/60 px-3 py-2 text-[11px]'
                      }
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium">
                          {payment.provider === 'alipay' ? '支付宝' : payment.provider === 'stripe' ? 'Stripe' : payment.provider === 'wechat' ? '微信支付' : payment.provider} · {payment.planId || '未指定套餐'}
                        </div>
                        <div className="truncate text-muted-foreground">{payment.tradeNo}</div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="font-semibold">¥{payment.amount.toFixed(2)}</div>
                        <div className="text-muted-foreground">
                          {payment.status === 'paid' ? '已支付' : payment.status === 'refunded' ? '已退款' : payment.status === 'closed' ? '已关闭' : payment.status}
                          {' · '}{new Date(payment.createdAt).toLocaleDateString()}
                        </div>
                        <div className="mt-1">
                          <Button size="sm" variant="ghost" className="h-6 px-1.5 text-[10px]" asChild>
                            <a href={`/api/billing/payments/${encodeURIComponent(payment.id)}/receipt`} download>
                              <Receipt className="h-3 w-3" /> 收据
                            </a>
                          </Button>
                          {payment.status === 'paid' && !invoices.some((invoice) => invoice.paymentId === payment.id) && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-6 px-1.5 text-[10px]"
                              onClick={() => openInvoiceDialog(payment)}
                            >
                              <FileText className="h-3 w-3" /> 开票
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {invoices.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-medium">我的发票申请</div>
                <div className="overflow-hidden rounded-lg border border-border/60">
                  {invoices.map((invoice, index) => (
                    <div
                      key={invoice.id}
                      className={
                        index === 0
                          ? 'flex items-start justify-between gap-2 px-3 py-2 text-[11px]'
                          : 'flex items-start justify-between gap-2 border-t border-border/60 px-3 py-2 text-[11px]'
                      }
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium">{invoice.title}</div>
                        <div className="truncate text-muted-foreground">
                          {invoice.tradeNo} · {invoice.email}
                        </div>
                        {invoice.note && <div className="mt-0.5 text-muted-foreground">备注：{invoice.note}</div>}
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="font-semibold">¥{invoice.amount.toFixed(2)}</div>
                        <div className={
                          invoice.status === 'issued'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : invoice.status === 'rejected'
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-amber-600 dark:text-amber-400'
                        }>
                          {invoice.status === 'issued' ? '已开票' : invoice.status === 'rejected' ? '已驳回' : '待处理'}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {isAdmin && payments.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-medium">最近支付流水</div>
                  <Button size="sm" variant="outline" asChild>
                    <a href="/api/admin/payments/export" download>
                      <Download className="h-3.5 w-3.5" /> 导出全站流水
                    </a>
                  </Button>
                </div>
                <div className="overflow-hidden rounded-lg border border-border/60">
                  {payments.map((payment, index) => (
                    <div
                      key={payment.id}
                      className={
                        index === 0
                          ? 'flex items-center justify-between gap-2 px-3 py-2 text-[11px]'
                          : 'flex items-center justify-between gap-2 border-t border-border/60 px-3 py-2 text-[11px]'
                      }
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium">
                          {payment.provider === 'alipay' ? '支付宝' : payment.provider === 'stripe' ? 'Stripe' : payment.provider === 'wechat' ? '微信支付' : payment.provider} · {payment.planId || '未指定套餐'}
                        </div>
                        <div className="truncate text-muted-foreground">
                          {payment.userId} · {payment.tradeNo}
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="font-semibold">¥{payment.amount.toFixed(2)}</div>
                        <div className="text-muted-foreground">
                          {payment.status === 'paid' ? '已支付' : payment.status === 'refunded' ? '已退款' : payment.status === 'closed' ? '已关闭' : payment.status}
                          {' · '}{new Date(payment.createdAt).toLocaleDateString()}
                        </div>
                        {payment.status === 'paid' && (
                          <div className="mt-1 flex justify-end gap-1">
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-6 px-1.5 text-[10px]"
                              title="标记退款（仅本地对账）"
                              disabled={updatingPayment === payment.id}
                              onClick={() => void markPayment(payment, 'refunded')}
                            >
                              <RotateCcw className="h-3 w-3" /> 退款
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-6 px-1.5 text-[10px]"
                              title="关闭订单（仅本地对账）"
                              disabled={updatingPayment === payment.id}
                              onClick={() => void markPayment(payment, 'closed')}
                            >
                              <Ban className="h-3 w-3" /> 关闭
                            </Button>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {loading && !summary && (
          <div className="h-24 animate-pulse rounded-xl bg-muted/40" />
        )}
      </CardContent>
      <Dialog
        open={Boolean(qrDialog)}
        onOpenChange={(open) => {
          if (!open) {
            setQrDialog(null)
            setQrPaymentStatus('pending')
            setQrCheckError('')
          }
        }}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>扫码支付 · {qrDialog?.planName}</DialogTitle>
            <DialogDescription>
              应付 ¥{qrDialog?.amount.toFixed(2)}，请使用{qrDialog?.provider === 'wechat' ? '微信' : '支付宝'}扫码，页面会自动确认到账并开通。
            </DialogDescription>
          </DialogHeader>
          {qrDialog && (
            <div className="flex flex-col items-center gap-3 py-2">
              <img src={qrDialog.qrImage} alt="支付二维码" className="h-56 w-56 rounded-lg border border-border" />
              <p className="text-[11px] text-muted-foreground">订单号：{qrDialog.outTradeNo}</p>
              {qrPaymentStatus === 'pending' && (
                <div className="flex items-center gap-2 rounded-full bg-emerald-500/10 px-3 py-1 text-[11px] text-emerald-700 dark:text-emerald-300">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                  等待支付，正在自动确认到账
                </div>
              )}
              {qrPaymentStatus === 'pending' && qrCheckError && (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-center text-[11px] text-amber-700 dark:text-amber-300">
                  暂时无法确认支付状态：{qrCheckError}。请勿重复付款，可稍后点击手动刷新。
                </div>
              )}
              {qrPaymentStatus === 'expired' && (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-center text-[11px] text-amber-700 dark:text-amber-300">
                  订单已超时，请关闭后重新下单。
                </div>
              )}
              {qrPaymentStatus === 'closed' && (
                <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-center text-[11px] text-rose-700 dark:text-rose-300">
                  订单已关闭，请关闭后重新下单。
                </div>
              )}
              {qrPaymentStatus === 'paid' && (
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-center text-[11px] text-emerald-700 dark:text-emerald-300">
                  支付成功，正在刷新套餐信息...
                </div>
              )}
              <Button
                variant="outline"
                size="sm"
                disabled={qrRefreshing || qrPaymentStatus !== 'pending'}
                onClick={() => void checkQrPayment(qrDialog.outTradeNo, true)}
              >
                <RefreshCw className={qrRefreshing ? 'h-3.5 w-3.5 animate-spin' : 'h-3.5 w-3.5'} />
                {qrPaymentStatus === 'pending'
                  ? '我已完成支付，立即确认'
                  : qrPaymentStatus === 'paid'
                    ? '支付成功'
                    : '订单已失效'}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
      <Dialog open={Boolean(invoicePayment)} onOpenChange={(open) => { if (!open) setInvoicePayment(null) }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>申请开票</DialogTitle>
            <DialogDescription>
              订单 {invoicePayment?.tradeNo} · 金额 ¥{invoicePayment?.amount.toFixed(2)}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-2">
              <Label>抬头类型</Label>
              <Select
                value={invoiceForm.titleType}
                onValueChange={(value) => setInvoiceForm((form) => ({ ...form, titleType: value }))}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="personal">个人</SelectItem>
                  <SelectItem value="company">企业</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="invoice-title">发票抬头</Label>
              <Input
                id="invoice-title"
                value={invoiceForm.title}
                onChange={(event) => setInvoiceForm((form) => ({ ...form, title: event.target.value }))}
                placeholder={invoiceForm.titleType === 'company' ? '公司全称' : '个人姓名'}
              />
            </div>
            {invoiceForm.titleType === 'company' && (
              <div className="space-y-2">
                <Label htmlFor="invoice-tax-no">税号</Label>
                <Input
                  id="invoice-tax-no"
                  value={invoiceForm.taxNo}
                  onChange={(event) => setInvoiceForm((form) => ({ ...form, taxNo: event.target.value }))}
                  placeholder="统一社会信用代码 / 纳税人识别号"
                />
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="invoice-email">接收邮箱</Label>
              <Input
                id="invoice-email"
                type="email"
                value={invoiceForm.email}
                onChange={(event) => setInvoiceForm((form) => ({ ...form, email: event.target.value }))}
                placeholder="finance@example.com"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setInvoicePayment(null)} disabled={submittingInvoice}>
              取消
            </Button>
            <Button onClick={() => void submitInvoice()} disabled={submittingInvoice}>
              {submittingInvoice ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <FileText className="h-3.5 w-3.5" />}
              提交申请
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
