'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Activity,
  BadgePercent,
  Coins,
  CreditCard,
  Download,
  RefreshCw,
  TrendingUp,
  Users,
} from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'

interface Metrics {
  generatedAt: string
  windowDays: number
  users: { total: number; newInWindow: number; paying: number; conversionRate: number }
  subscriptions: { active: number; trialing: number; pastDue: number; canceledInWindow: number }
  revenue: { windowCny: number; paidOrdersInWindow: number; refundedInWindowCny: number; arpuCny: number; arppuCny: number }
  mrrCny: number
  arrCny: number
  atRiskMrrCny: number
  atRiskSubscriptions: Array<{
    userId: string
    username: string
    planId: string
    planName: string
    status: string
    mrrCny: number
    currentPeriodEnd: string | null
  }>
  trial: { started: number; converted: number; conversionRate: number }
  promos: { codes: number; activeCodes: number; redemptions: number; redemptionRate: number }
  funnel: {
    upgradeHintImpressions: number
    upgradeHintClicks: number
    planViewed: number
    checkoutStarted: number
    checkoutCompleted: number
    clickThroughRate: number
    checkoutStartRate: number
    checkoutCompletionRate: number
  }
  planBreakdown: Array<{ planId: string; name: string; subscribers: number; mrrCny: number }>
  dailyRevenue: Array<{ date: string; amountCny: number; orders: number }>
}

function formatCurrency(value: number): string {
  return `¥${Number(value || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function formatPercent(value: number): string {
  return `${(Number(value || 0) * 100).toFixed(1)}%`
}

function KpiCard(props: {
  icon: React.ReactNode
  label: string
  value: string
  hint?: string
  tone: string
}) {
  return (
    <Card className="border-border/60">
      <CardContent className="flex items-center gap-3 p-4">
        <span className={cn('flex h-10 w-10 items-center justify-center rounded-xl', props.tone)}>
          {props.icon}
        </span>
        <div className="min-w-0">
          <p className="text-[11px] text-muted-foreground">{props.label}</p>
          <p className="text-xl font-semibold tabular-nums">{props.value}</p>
          {props.hint && <p className="truncate text-[10px] text-muted-foreground">{props.hint}</p>}
        </div>
      </CardContent>
    </Card>
  )
}

function FunnelRow(props: { label: string; value: number; total: number; base: number; tone: string }) {
  const width = props.base > 0 ? Math.min(100, Math.max(2, (props.value / props.base) * 100)) : 0
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-muted-foreground">{props.label}</span>
        <span className="font-medium tabular-nums">
          {props.value}
          <span className="ml-1 text-[10px] font-normal text-muted-foreground">{props.total > 0 ? `(${formatPercent(props.total)})` : ''}</span>
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-muted">
        <div className={cn('h-full rounded-full transition-all', props.tone)} style={{ width: `${width}%` }} />
      </div>
    </div>
  )
}

export function BusinessMetricsPanel() {
  const [metrics, setMetrics] = useState<Metrics | null>(null)
  const [loading, setLoading] = useState(true)
  const [windowDays, setWindowDays] = useState('30')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const data = await api<{ metrics: Metrics }>(`/api/admin/business-metrics?days=${windowDays}`)
      setMetrics(data.metrics)
    } catch (e) {
      toast.error('加载经营指标失败', { description: (e as Error).message })
    } finally {
      setLoading(false)
    }
  }, [windowDays])

  useEffect(() => {
    void load()
  }, [load])

  const maxDaily = useMemo(
    () => Math.max(1, ...(metrics?.dailyRevenue.map((entry) => entry.amountCny) ?? [0])),
    [metrics]
  )

  if (loading && !metrics) {
    return (
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((item) => <Skeleton key={item} className="h-24 rounded-xl" />)}
      </div>
    )
  }
  if (!metrics) return null

  const funnelTotal = Math.max(1, metrics.users.total)
  const trialRate = metrics.users.total > 0 ? metrics.trial.started / metrics.users.total : 0
  const payingRate = metrics.users.conversionRate

  return (
    <Card className="border-border/60">
      <CardHeader className="gap-3 border-b border-border/60 pb-4">
        <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
          <div>
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <span className="flex h-6 w-6 items-center justify-center rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                <TrendingUp className="h-3.5 w-3.5" />
              </span>
              经营概览
            </CardTitle>
            <CardDescription className="mt-1 text-xs">
              收入、MRR、付费转化与优惠码效果 · 数据截至 {new Date(metrics.generatedAt).toLocaleTimeString('zh-CN')}
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Select value={windowDays} onValueChange={setWindowDays}>
              <SelectTrigger className="h-8 w-28 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="7">近 7 天</SelectItem>
                <SelectItem value="30">近 30 天</SelectItem>
                <SelectItem value="90">近 90 天</SelectItem>
              </SelectContent>
            </Select>
            <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
              <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
              刷新
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                window.location.href = `/api/admin/business-metrics/export?days=${windowDays}`
              }}
            >
              <Download className="h-3.5 w-3.5" />
              导出 CSV
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4 pt-4">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <KpiCard
            icon={<Coins className="h-5 w-5" />}
            label={`近 ${metrics.windowDays} 天收入`}
            value={formatCurrency(metrics.revenue.windowCny)}
            hint={`${metrics.revenue.paidOrdersInWindow} 笔支付 · 退款 ${formatCurrency(metrics.revenue.refundedInWindowCny)}`}
            tone="bg-emerald-500/10 text-emerald-600"
          />
          <KpiCard
            icon={<CreditCard className="h-5 w-5" />}
            label="MRR / ARR"
            value={formatCurrency(metrics.mrrCny)}
            hint={`ARR ${formatCurrency(metrics.arrCny)}${metrics.atRiskMrrCny > 0 ? ` · 欠费风险 ${formatCurrency(metrics.atRiskMrrCny)}` : ''}`}
            tone="bg-sky-500/10 text-sky-600"
          />
          <KpiCard
            icon={<Users className="h-5 w-5" />}
            label="付费转化率"
            value={formatPercent(metrics.users.conversionRate)}
            hint={`${metrics.users.paying} / ${metrics.users.total} 用户付费`}
            tone="bg-violet-500/10 text-violet-600"
          />
          <KpiCard
            icon={<BadgePercent className="h-5 w-5" />}
            label="优惠码兑换"
            value={String(metrics.promos.redemptions)}
            hint={`${metrics.promos.activeCodes} 个有效码 · 兑换率 ${formatPercent(metrics.promos.redemptionRate)}`}
            tone="bg-amber-500/10 text-amber-600"
          />
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-border/60 p-4">
            <div className="mb-3 flex items-center gap-1.5 text-xs font-medium">
              <Activity className="h-3.5 w-3.5 text-muted-foreground" />
              付费转化漏斗
            </div>
            <div className="space-y-3">
              <FunnelRow label="注册用户" value={metrics.users.total} total={1} base={funnelTotal} tone="bg-sky-500" />
              <FunnelRow label="开启试用" value={metrics.trial.started} total={trialRate} base={funnelTotal} tone="bg-amber-500" />
              <FunnelRow
                label="试用转付费"
                value={metrics.trial.converted}
                total={metrics.trial.conversionRate}
                base={Math.max(1, metrics.trial.started)}
                tone="bg-emerald-500"
              />
              <FunnelRow label="付费用户" value={metrics.users.paying} total={payingRate} base={funnelTotal} tone="bg-emerald-600" />
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2 border-t border-border/60 pt-3 text-center text-[10px] text-muted-foreground">
              <div><div className="text-sm font-semibold tabular-nums text-foreground">{metrics.users.newInWindow}</div>新增用户</div>
              <div><div className="text-sm font-semibold tabular-nums text-foreground">{formatCurrency(metrics.revenue.arpuCny)}</div>ARPU</div>
              <div><div className="text-sm font-semibold tabular-nums text-foreground">{formatCurrency(metrics.revenue.arppuCny)}</div>ARPPU</div>
            </div>
          </div>

          <div className="rounded-xl border border-border/60 p-4">
            <div className="mb-3 flex items-center justify-between text-xs font-medium">
              <span className="flex items-center gap-1.5">
                <Coins className="h-3.5 w-3.5 text-muted-foreground" />
                每日收入
              </span>
              <span className="text-[10px] font-normal text-muted-foreground">峰值 {formatCurrency(maxDaily)}</span>
            </div>
            <div className="flex h-24 items-end gap-[3px]">
              {metrics.dailyRevenue.map((entry) => (
                <div
                  key={entry.date}
                  className={cn(
                    'flex-1 rounded-t-sm transition-all',
                    entry.amountCny > 0 ? 'bg-gradient-to-t from-emerald-600 to-emerald-400' : 'bg-muted'
                  )}
                  style={{ height: `${Math.max(4, (entry.amountCny / maxDaily) * 100)}%` }}
                  title={`${entry.date} · ${formatCurrency(entry.amountCny)} · ${entry.orders} 笔`}
                />
              ))}
            </div>
            <div className="mt-2 flex justify-between text-[10px] text-muted-foreground">
              <span>{metrics.dailyRevenue[0]?.date.slice(5) ?? ''}</span>
              <span>{metrics.dailyRevenue[metrics.dailyRevenue.length - 1]?.date.slice(5) ?? ''}</span>
            </div>
            <div className="mt-3 flex items-center justify-between rounded-lg bg-muted/40 px-3 py-2 text-[11px]">
              <span className="text-muted-foreground">订阅结构 · 有效 {metrics.subscriptions.active} / 试用 {metrics.subscriptions.trialing}</span>
              <span className={metrics.subscriptions.pastDue > 0 ? 'font-medium text-rose-600 dark:text-rose-400' : 'text-muted-foreground'}>
                欠费 {metrics.subscriptions.pastDue} · 流失 {metrics.subscriptions.canceledInWindow}
              </span>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-border/60 p-4">
          <div className="mb-2 flex items-center justify-between text-xs font-medium">
            <span className="flex items-center gap-1.5">
              <BadgePercent className="h-3.5 w-3.5 text-muted-foreground" />
              升级引导转化
            </span>
            <span className="text-[10px] font-normal text-muted-foreground">
              提示 → 套餐页 → 结算 → 支付完成
            </span>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <div className="rounded-lg bg-muted/40 px-3 py-2">
              <div className="text-[10px] text-muted-foreground">提示曝光</div>
              <div className="text-lg font-semibold tabular-nums">{metrics.funnel.upgradeHintImpressions}</div>
            </div>
            <div className="rounded-lg bg-muted/40 px-3 py-2">
              <div className="text-[10px] text-muted-foreground">点击率</div>
              <div className="text-lg font-semibold tabular-nums">{formatPercent(metrics.funnel.clickThroughRate)}</div>
            </div>
            <div className="rounded-lg bg-muted/40 px-3 py-2">
              <div className="text-[10px] text-muted-foreground">套餐页浏览</div>
              <div className="text-lg font-semibold tabular-nums">{metrics.funnel.planViewed}</div>
            </div>
            <div className="rounded-lg bg-muted/40 px-3 py-2">
              <div className="text-[10px] text-muted-foreground">发起结算</div>
              <div className="text-lg font-semibold tabular-nums">{metrics.funnel.checkoutStarted}</div>
            </div>
            <div className="rounded-lg bg-muted/40 px-3 py-2">
              <div className="text-[10px] text-muted-foreground">支付完成</div>
              <div className="text-lg font-semibold tabular-nums">{metrics.funnel.checkoutCompleted}</div>
            </div>
          </div>
        </div>

        {metrics.planBreakdown.length > 0 && (
          <div className="rounded-xl border border-border/60 p-4">
            <div className="mb-2 text-xs font-medium">套餐收入结构</div>
            <div className="space-y-2">
              {metrics.planBreakdown.map((plan) => {
                const width = metrics.mrrCny > 0 ? (plan.mrrCny / metrics.mrrCny) * 100 : 0
                return (
                  <div key={plan.planId} className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span>{plan.name} <span className="text-muted-foreground">· {plan.subscribers} 订阅</span></span>
                      <span className="tabular-nums">{formatCurrency(plan.mrrCny)}</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-gradient-to-r from-sky-500 to-emerald-500" style={{ width: `${Math.max(2, width)}%` }} />
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {metrics.atRiskSubscriptions.length > 0 && (
          <div className="rounded-xl border border-rose-500/25 bg-rose-500/[0.03] p-4">
            <div className="mb-2 flex items-center justify-between text-xs font-medium">
              <span className="text-rose-600 dark:text-rose-400">欠费风险订阅（{metrics.atRiskSubscriptions.length}）</span>
              <span className="text-[10px] font-normal text-muted-foreground">
                建议联系用户更新支付方式，避免宽限期后降级
              </span>
            </div>
            <div className="space-y-1.5">
              {metrics.atRiskSubscriptions.slice(0, 10).map((sub) => (
                <div
                  key={`${sub.userId}-${sub.planId}`}
                  className="flex items-center justify-between rounded-lg bg-background/70 px-3 py-1.5 text-[11px]"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate font-medium">{sub.username}</span>
                    <span className="text-muted-foreground">{sub.planName}</span>
                    <span className="rounded bg-rose-500/10 px-1.5 py-0.5 text-[10px] text-rose-600 dark:text-rose-400">
                      {sub.status === 'unpaid' ? '已欠费' : '扣款失败'}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-3 text-muted-foreground">
                    {sub.currentPeriodEnd && (
                      <span>周期至 {sub.currentPeriodEnd.slice(0, 10)}</span>
                    )}
                    <span className="font-medium tabular-nums text-foreground">{formatCurrency(sub.mrrCny)}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
