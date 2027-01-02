'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  Ban,
  CheckCircle2,
  CreditCard,
  Download,
  FileDown,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Wallet,
} from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useCurrentUser } from '@/lib/use-current-user-role'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { BillingInvoicesPanel } from '@/components/views/billing-invoices-panel'
import { BusinessMetricsPanel } from '@/components/views/business-metrics-panel'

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

interface PaymentChannel {
  id: string
  label: string
  enabled: boolean
}

type PaymentStatus = 'paid' | 'refunded' | 'closed'

const PROVIDER_LABEL: Record<string, string> = {
  stripe: 'Stripe',
  alipay: '支付宝',
  wechat: '微信支付',
  manual: '人工',
}

const STATUS_LABEL: Record<string, string> = {
  paid: '已支付',
  refunded: '已退款',
  closed: '已关闭',
  pending: '待支付',
}

const STATUS_STYLE: Record<string, string> = {
  paid: 'border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  refunded: 'border-amber-500/20 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  closed: 'border-zinc-500/20 bg-zinc-500/10 text-zinc-600 dark:text-zinc-300',
  pending: 'border-sky-500/20 bg-sky-500/10 text-sky-700 dark:text-sky-300',
}

function formatCurrency(value: number): string {
  return `¥${Number(value || 0).toLocaleString('zh-CN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

function formatDate(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function buildQuery(filters: { userId: string; status: string; provider: string }, includeLimit = false): string {
  const params = new URLSearchParams()
  if (includeLimit) params.set('limit', '200')
  if (filters.userId.trim()) params.set('userId', filters.userId.trim())
  if (filters.status !== 'all') params.set('status', filters.status)
  if (filters.provider !== 'all') params.set('provider', filters.provider)
  const query = params.toString()
  return query ? `?${query}` : ''
}

export function BillingView() {
  const currentUser = useCurrentUser()
  const isAdmin = currentUser?.role === 'admin'
  const [payments, setPayments] = useState<PaymentRecord[]>([])
  const [summary, setSummary] = useState({ count: 0, totalAmount: 0 })
  const [channels, setChannels] = useState<PaymentChannel[]>([])
  const [draftFilters, setDraftFilters] = useState({ userId: '', status: 'all', provider: 'all' })
  const [filters, setFilters] = useState({ userId: '', status: 'all', provider: 'all' })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busyId, setBusyId] = useState('')

  const load = useCallback(async () => {
    if (!isAdmin) {
      setLoading(false)
      return
    }
    setLoading(true)
    setError('')
    try {
      const data = await api<{
        payments: PaymentRecord[]
        summary?: { count?: number; totalAmount?: number }
        channels?: PaymentChannel[]
      }>(`/api/admin/payments${buildQuery(filters, true)}`)
      setPayments(data.payments || [])
      setChannels(data.channels || [])
      setSummary({
        count: Number(data.summary?.count ?? data.payments?.length ?? 0),
        totalAmount: Number(data.summary?.totalAmount ?? 0),
      })
    } catch (e) {
      setError((e as Error).message || '加载支付流水失败')
      setPayments([])
    } finally {
      setLoading(false)
    }
  }, [filters, isAdmin])

  useEffect(() => {
    void load()
  }, [load])

  const statusCounts = useMemo(
    () =>
      payments.reduce(
        (counts, payment) => {
          if (payment.status === 'paid') counts.paid += 1
          else if (payment.status === 'refunded') counts.refunded += 1
          else if (payment.status === 'closed') counts.closed += 1
          return counts
        },
        { paid: 0, refunded: 0, closed: 0 }
      ),
    [payments]
  )

  const applyFilters = () => {
    setFilters({ ...draftFilters, userId: draftFilters.userId.trim() })
  }

  const resetFilters = () => {
    const empty = { userId: '', status: 'all', provider: 'all' }
    setDraftFilters(empty)
    setFilters(empty)
  }

  const updateStatus = async (payment: PaymentRecord, status: PaymentStatus) => {
    setBusyId(payment.id)
    try {
      await api('/api/admin/payments', {
        method: 'PATCH',
        body: JSON.stringify({ id: payment.id, status }),
      })
      toast.success(
        status === 'refunded'
          ? '已标记退款，流水已更新'
          : status === 'closed'
            ? '订单已关闭'
            : '已恢复为已支付'
      )
      await load()
    } catch (e) {
      toast.error('更新订单失败', { description: (e as Error).message })
    } finally {
      setBusyId('')
    }
  }

  if (currentUser && !isAdmin) {
    return (
      <Card className="mx-auto max-w-xl">
        <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-600">
            <ShieldAlert className="h-6 w-6" />
          </span>
          <div>
            <h2 className="text-base font-semibold">仅管理员可访问</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              计费流水包含全站支付订单与用户信息，请使用管理员账号登录。
            </p>
          </div>
        </CardContent>
      </Card>
    )
  }

  const exportHref = `/api/admin/payments/export${buildQuery(filters)}`

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-lg shadow-emerald-500/20">
              <CreditCard className="h-5 w-5" />
            </span>
            <div>
              <h1 className="text-xl font-semibold tracking-tight">计费流水</h1>
              <p className="text-xs text-muted-foreground">全站支付订单、人工对账与 CSV 导出</p>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading || !isAdmin}>
            <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} />
            刷新
          </Button>
          {isAdmin && <Button size="sm" asChild>
            <a href={exportHref} download>
              <Download className="h-4 w-4" />
              导出当前结果
            </a>
          </Button>}
        </div>
      </div>

      {isAdmin && <BusinessMetricsPanel />}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="border-border/60">
          <CardContent className="flex items-center gap-3 p-4">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/10 text-sky-600">
              <Wallet className="h-5 w-5" />
            </span>
            <div>
              <p className="text-[11px] text-muted-foreground">筛选结果</p>
              <p className="text-xl font-semibold tabular-nums">{summary.count}</p>
            </div>
          </CardContent>
        </Card>
        <Card className="border-border/60">
          <CardContent className="flex items-center gap-3 p-4">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600">
              <CheckCircle2 className="h-5 w-5" />
            </span>
            <div>
              <p className="text-[11px] text-muted-foreground">已支付金额</p>
              <p className="text-xl font-semibold tabular-nums">{formatCurrency(summary.totalAmount)}</p>
            </div>
          </CardContent>
        </Card>
        <Card className="border-border/60">
          <CardContent className="flex items-center gap-3 p-4">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/10 text-amber-600">
              <RotateCcw className="h-5 w-5" />
            </span>
            <div>
              <p className="text-[11px] text-muted-foreground">退款 / 关闭</p>
              <p className="text-xl font-semibold tabular-nums">
                {statusCounts.refunded} <span className="text-sm font-normal text-muted-foreground">/ {statusCounts.closed}</span>
              </p>
            </div>
          </CardContent>
        </Card>
        <Card className="border-border/60">
          <CardContent className="flex items-center gap-3 p-4">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-500/10 text-violet-600">
              <CheckCircle2 className="h-5 w-5" />
            </span>
            <div>
              <p className="text-[11px] text-muted-foreground">已支付订单</p>
              <p className="text-xl font-semibold tabular-nums">{statusCounts.paid}</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {channels.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border/60 bg-muted/20 px-3 py-2.5">
          <span className="mr-1 text-[11px] font-medium text-muted-foreground">支付渠道</span>
          {channels.map((channel) => (
            <Badge
              key={channel.id}
              variant="outline"
              className={cn(
                'gap-1.5 text-[10px]',
                channel.enabled
                  ? 'border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-zinc-500/20 bg-zinc-500/5 text-muted-foreground'
              )}
            >
              <span
                className={cn(
                  'h-1.5 w-1.5 rounded-full',
                  channel.enabled ? 'bg-emerald-500' : 'bg-zinc-400'
                )}
              />
              {channel.label}
              <span className="opacity-70">{channel.enabled ? '已启用' : '未配置'}</span>
            </Badge>
          ))}
        </div>
      )}

      <Card className="border-border/60">
        <CardHeader className="gap-3 border-b border-border/60 pb-4">
          <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
            <div>
              <CardTitle className="text-sm font-semibold">支付订单</CardTitle>
              <CardDescription className="mt-1 text-xs">
                人工对账仅更新本地订单状态，真实渠道退款请在支付服务商后台完成
              </CardDescription>
            </div>
            <Badge variant="outline" className="w-fit text-[10px] text-muted-foreground">
              最多显示 200 条
            </Badge>
          </div>
          <div className="grid gap-2 md:grid-cols-[minmax(180px,1fr)_150px_150px_auto]">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={draftFilters.userId}
                onChange={(event) => setDraftFilters((current) => ({ ...current, userId: event.target.value }))}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') applyFilters()
                }}
                placeholder="按用户 ID 筛选"
                className="h-9 pl-8 text-xs"
              />
            </div>
            <Select
              value={draftFilters.provider}
              onValueChange={(value) => setDraftFilters((current) => ({ ...current, provider: value }))}
            >
              <SelectTrigger className="h-9 text-xs">
                <SelectValue placeholder="支付渠道" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">全部渠道</SelectItem>
                <SelectItem value="stripe">Stripe</SelectItem>
                <SelectItem value="alipay">支付宝</SelectItem>
                <SelectItem value="wechat">微信支付</SelectItem>
                <SelectItem value="manual">人工</SelectItem>
              </SelectContent>
            </Select>
            <Select
              value={draftFilters.status}
              onValueChange={(value) => setDraftFilters((current) => ({ ...current, status: value }))}
            >
              <SelectTrigger className="h-9 text-xs">
                <SelectValue placeholder="订单状态" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">全部状态</SelectItem>
                <SelectItem value="paid">已支付</SelectItem>
                <SelectItem value="refunded">已退款</SelectItem>
                <SelectItem value="closed">已关闭</SelectItem>
              </SelectContent>
            </Select>
            <div className="flex gap-2">
              <Button size="sm" className="h-9 flex-1 md:flex-none" onClick={applyFilters}>
                <Search className="h-3.5 w-3.5" />
                筛选
              </Button>
              <Button size="sm" variant="ghost" className="h-9" onClick={resetFilters}>
                重置
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {error && (
            <div className="m-4 flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-700 dark:text-rose-300">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {loading && payments.length === 0 && (
            <div className="space-y-3 p-4">
              {[0, 1, 2, 3].map((item) => (
                <Skeleton key={item} className="h-14 rounded-xl" />
              ))}
            </div>
          )}

          {!loading && !error && payments.length === 0 && (
            <div className="flex flex-col items-center gap-2 px-4 py-14 text-center">
              <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
                <CreditCard className="h-5 w-5" />
              </span>
              <p className="text-sm font-medium">暂无匹配的支付流水</p>
              <p className="text-xs text-muted-foreground">调整筛选条件，或等待用户完成首笔支付。</p>
            </div>
          )}

          {payments.length > 0 && (
            <>
              <div className="hidden overflow-x-auto md:block">
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="pl-4 text-[11px]">时间</TableHead>
                      <TableHead className="text-[11px]">渠道 / 订单号</TableHead>
                      <TableHead className="text-[11px]">用户 / 套餐</TableHead>
                      <TableHead className="text-right text-[11px]">金额</TableHead>
                      <TableHead className="text-[11px]">状态</TableHead>
                      <TableHead className="pr-4 text-right text-[11px]">对账</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {payments.map((payment) => (
                      <TableRow key={payment.id}>
                        <TableCell className="pl-4 text-xs text-muted-foreground">
                          {formatDate(payment.createdAt)}
                        </TableCell>
                        <TableCell>
                          <div className="text-xs font-medium">
                            {PROVIDER_LABEL[payment.provider] || payment.provider}
                          </div>
                          <div className="mt-0.5 max-w-[220px] truncate font-mono text-[10px] text-muted-foreground" title={payment.tradeNo}>
                            {payment.tradeNo || '—'}
                          </div>
                        </TableCell>
                        <TableCell>
                          <a
                            href={`/?view=users&userId=${encodeURIComponent(payment.userId)}`}
                            className="block max-w-[150px] truncate font-mono text-[11px] text-sky-600 hover:underline dark:text-sky-400"
                            title={`查看用户 ${payment.userId} 并调整套餐`}
                          >
                            {payment.userId}
                          </a>
                          <div className="mt-0.5 text-[10px] text-muted-foreground">{payment.planId || '未指定套餐'}</div>
                        </TableCell>
                        <TableCell className="text-right text-xs font-semibold tabular-nums">
                          {formatCurrency(payment.amount)}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant="outline"
                            className={cn('text-[10px]', STATUS_STYLE[payment.status] || '')}
                          >
                            {STATUS_LABEL[payment.status] || payment.status}
                          </Badge>
                          {payment.note && (
                            <p className="mt-1 max-w-[150px] truncate text-[10px] text-muted-foreground" title={payment.note}>
                              {payment.note}
                            </p>
                          )}
                        </TableCell>
                        <TableCell className="pr-4 text-right">
                          <div className="flex justify-end gap-1">
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 px-2 text-[10px]"
                              asChild
                            >
                              <a
                                href={`/api/admin/payments/${encodeURIComponent(payment.id)}/receipt`}
                                download
                                title="下载单笔订单收据"
                              >
                                <FileDown className="h-3 w-3" />
                                收据
                              </a>
                            </Button>
                            {payment.status === 'paid' && (
                              <>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 px-2 text-[10px]"
                                  disabled={busyId === payment.id}
                                  onClick={() => void updateStatus(payment, 'refunded')}
                                >
                                  <RotateCcw className="h-3 w-3" />
                                  退款
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 px-2 text-[10px]"
                                  disabled={busyId === payment.id}
                                  onClick={() => void updateStatus(payment, 'closed')}
                                >
                                  <Ban className="h-3 w-3" />
                                  关闭
                                </Button>
                              </>
                            )}
                            {payment.status !== 'paid' && (
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-7 px-2 text-[10px]"
                                disabled={busyId === payment.id}
                                onClick={() => void updateStatus(payment, 'paid')}
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                恢复已支付
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <div className="divide-y divide-border/60 md:hidden">
                {payments.map((payment) => (
                  <div key={payment.id} className="space-y-3 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold">
                          {PROVIDER_LABEL[payment.provider] || payment.provider} · {payment.planId || '未指定套餐'}
                        </div>
                        <div className="mt-1 truncate font-mono text-[10px] text-muted-foreground">
                          {payment.tradeNo || '—'}
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="text-sm font-semibold tabular-nums">{formatCurrency(payment.amount)}</div>
                        <Badge
                          variant="outline"
                          className={cn('mt-1 text-[10px]', STATUS_STYLE[payment.status] || '')}
                        >
                          {STATUS_LABEL[payment.status] || payment.status}
                        </Badge>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-[10px] text-muted-foreground">
                      <span className="truncate font-mono">用户 {payment.userId}</span>
                      <span className="text-right">{formatDate(payment.createdAt)}</span>
                    </div>
                    <div className="flex justify-end gap-1">
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 px-2 text-[10px]"
                        asChild
                      >
                        <a
                          href={`/api/admin/payments/${encodeURIComponent(payment.id)}/receipt`}
                          download
                        >
                          <FileDown className="h-3 w-3" />
                          收据
                        </a>
                      </Button>
                      {payment.status === 'paid' ? (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-[10px]"
                            disabled={busyId === payment.id}
                            onClick={() => void updateStatus(payment, 'refunded')}
                          >
                            <RotateCcw className="h-3 w-3" />
                            退款
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-[10px]"
                            disabled={busyId === payment.id}
                            onClick={() => void updateStatus(payment, 'closed')}
                          >
                            <Ban className="h-3 w-3" />
                            关闭
                          </Button>
                        </>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-[10px]"
                          disabled={busyId === payment.id}
                          onClick={() => void updateStatus(payment, 'paid')}
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          恢复已支付
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </CardContent>
      </Card>
      {isAdmin && <BillingInvoicesPanel />}
    </div>
  )
}
