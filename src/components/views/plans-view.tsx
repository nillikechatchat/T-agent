'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Gauge,
  Loader2,
  RefreshCw,
  Sparkles,
  TrendingUp,
  Zap,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { BillingSection } from '@/components/settings/billing-section'
import { trackFunnelEvent } from '@/lib/funnel-client'
import { apiFetch } from '@/lib/api'

interface QuotaStatus {
  enabled: boolean
  unlimited: boolean
  tokensUsed: number
  tokensLimit: number
  costUsed: number
  costLimit: number
  resetAt: string
  planId?: string | null
  planName?: string | null
  monthlyTokensUsed?: number
  monthlyTokenLimit?: number
}

function percent(used: number, limit: number): number {
  if (limit <= 0) return 0
  return Math.min(100, Math.max(0, Math.round((used / limit) * 100)))
}

function formatNumber(value: number): string {
  return Number(value || 0).toLocaleString('zh-CN')
}

export function PlansView() {
  const [quota, setQuota] = useState<QuotaStatus | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')

  const loadQuota = useCallback(async () => {
    try {
      const res = await apiFetch('/api/usage/quota', { cache: 'no-store' })
      const data = (await res.json().catch(() => ({}))) as {
        quota?: QuotaStatus
        error?: string
      }
      if (!res.ok && !data.quota) {
        throw new Error(data.error || '加载套餐用量失败')
      }
      setQuota(data.quota || null)
      trackFunnelEvent('plan_viewed', { onceKey: 'session' })
    } catch (e) {
      setError((e as Error).message || '加载套餐用量失败')
    } finally {
      setLoaded(true)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    void loadQuota()
  }, [loadQuota])

  useEffect(() => {
    const refreshOnFocus = () => void loadQuota()
    window.addEventListener('focus', refreshOnFocus)
    return () => window.removeEventListener('focus', refreshOnFocus)
  }, [loadQuota])

  const tokenPercent = quota ? percent(quota.tokensUsed, quota.tokensLimit) : 0
  const costPercent = quota ? percent(quota.costUsed, quota.costLimit) : 0
  const monthlyPercent = quota ? percent(quota.monthlyTokensUsed ?? 0, quota.monthlyTokenLimit ?? 0) : 0
  const quotaExhausted = Boolean(
    quota &&
    !quota.unlimited &&
    (
      (quota.tokensLimit > 0 && quota.tokensUsed >= quota.tokensLimit) ||
      (quota.costLimit > 0 && quota.costUsed >= quota.costLimit) ||
      ((quota.monthlyTokenLimit ?? 0) > 0 && (quota.monthlyTokensUsed ?? 0) >= (quota.monthlyTokenLimit ?? 0))
    )
  )
  const quotaNearLimit = Boolean(
    quota &&
    !quota.unlimited &&
    !quotaExhausted &&
    (
      (quota.tokensLimit > 0 && tokenPercent >= 80) ||
      (quota.costLimit > 0 && costPercent >= 80) ||
      ((quota.monthlyTokenLimit ?? 0) > 0 && monthlyPercent >= 80)
    )
  )

  const scrollToPlans = () => {
    document.getElementById('billing-plans')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const refreshQuota = () => {
    setError('')
    setRefreshing(true)
    void loadQuota()
  }

  return (
    <div className="space-y-5">
      <div className="relative overflow-hidden rounded-2xl border border-emerald-500/20 bg-gradient-to-br from-emerald-500/10 via-teal-500/5 to-background p-5">
        <div className="pointer-events-none absolute -right-12 -top-12 h-36 w-36 rounded-full bg-emerald-500/10 blur-2xl" />
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-lg shadow-emerald-500/20">
              <Sparkles className="h-6 w-6" />
            </span>
            <div>
              <h1 className="text-lg font-semibold tracking-tight">套餐与用量</h1>
              <p className="mt-0.5 text-xs text-muted-foreground">
                查看当前订阅、额度消耗，按需试用或升级套餐
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <TrendingUp className="h-4 w-4 text-emerald-500" />
              <span>用量实时统计，配额日按配置时区对齐</span>
            </div>
            <Button variant="outline" size="sm" onClick={refreshQuota} disabled={refreshing}>
              <RefreshCw className={refreshing ? 'h-3.5 w-3.5 animate-spin' : 'h-3.5 w-3.5'} />
              刷新额度
            </Button>
          </div>
        </div>
      </div>

      {!loaded && (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-border/60 bg-muted/20 px-3 py-8 text-xs text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin text-emerald-500" />
          正在读取当前套餐与额度...
        </div>
      )}

      {loaded && error && !quota && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-3 text-xs text-rose-700 dark:text-rose-300">
          <span>{error}</span>
          <Button variant="outline" size="sm" onClick={refreshQuota}>
            <RefreshCw className="h-3.5 w-3.5" />
            重试
          </Button>
        </div>
      )}

      {loaded && quota && (quotaExhausted || quotaNearLimit) && (
        <div
          className={
            quotaExhausted
              ? 'flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3'
              : 'flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3'
          }
        >
          <div className="flex items-center gap-2.5">
            {quotaExhausted ? (
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
            ) : (
              <Zap className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            )}
            <div>
              <div className="text-xs font-medium">
                {quotaExhausted ? '当前套餐额度已用尽' : '当前套餐额度即将用尽'}
              </div>
              <div className="mt-0.5 text-[11px] text-muted-foreground">
                {quotaExhausted
                  ? '升级套餐或等待配额重置后即可继续使用。'
                  : '建议提前升级套餐，避免任务执行中途受限。'}
              </div>
            </div>
          </div>
          <Button size="sm" onClick={scrollToPlans}>
            查看套餐
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      )}

      {loaded && quota && (
        <Card className="border-border/60">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <span className="flex h-6 w-6 items-center justify-center rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                <Gauge className="h-3.5 w-3.5" />
              </span>
              当前配额
            </CardTitle>
            <div className="flex flex-wrap items-center gap-2">
              <CardDescription className="text-xs">
                {quota.planName ? `${quota.planName} · ` : ''}
                {quota.unlimited ? '当前账号不受配额限制' : `下次重置：${new Date(quota.resetAt).toLocaleString('zh-CN')}`}
              </CardDescription>
              {quota.unlimited && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" />
                  不限量权益
                </span>
              )}
            </div>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-border/60 bg-muted/20 p-3">
              <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                <span>今日 token</span>
                <span>{quota.tokensLimit > 0 ? `${tokenPercent}%` : '不限'}</span>
              </div>
              <div className="mt-1 text-lg font-semibold tabular-nums">
                {formatNumber(quota.tokensUsed)}
                <span className="ml-1 text-xs font-normal text-muted-foreground">
                  / {quota.tokensLimit > 0 ? formatNumber(quota.tokensLimit) : '不限'}
                </span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                <div
                  className={tokenPercent >= 100 ? 'h-full rounded-full bg-rose-500' : tokenPercent >= 80 ? 'h-full rounded-full bg-amber-500' : 'h-full rounded-full bg-emerald-500'}
                  style={{ width: `${quota.tokensLimit > 0 ? tokenPercent : 0}%` }}
                />
              </div>
            </div>
            <div className="rounded-xl border border-border/60 bg-muted/20 p-3">
              <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                <span>今日费用</span>
                <span>{quota.costLimit > 0 ? `${costPercent}%` : '不限'}</span>
              </div>
              <div className="mt-1 text-lg font-semibold tabular-nums">
                ¥{Number(quota.costUsed || 0).toFixed(2)}
                <span className="ml-1 text-xs font-normal text-muted-foreground">
                  / {quota.costLimit > 0 ? `¥${quota.costLimit}` : '不限'}
                </span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                <div
                  className={costPercent >= 100 ? 'h-full rounded-full bg-rose-500' : costPercent >= 80 ? 'h-full rounded-full bg-amber-500' : 'h-full rounded-full bg-emerald-500'}
                  style={{ width: `${quota.costLimit > 0 ? costPercent : 0}%` }}
                />
              </div>
            </div>
            <div className="rounded-xl border border-border/60 bg-muted/20 p-3">
              <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                <span>本月 token</span>
                <span>{quota.monthlyTokenLimit && quota.monthlyTokenLimit > 0 ? `${monthlyPercent}%` : '不限'}</span>
              </div>
              <div className="mt-1 text-lg font-semibold tabular-nums">
                {formatNumber(quota.monthlyTokensUsed ?? 0)}
                <span className="ml-1 text-xs font-normal text-muted-foreground">
                  / {quota.monthlyTokenLimit && quota.monthlyTokenLimit > 0 ? formatNumber(quota.monthlyTokenLimit) : '不限'}
                </span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                <div
                  className={monthlyPercent >= 100 ? 'h-full rounded-full bg-rose-500' : monthlyPercent >= 80 ? 'h-full rounded-full bg-amber-500' : 'h-full rounded-full bg-emerald-500'}
                  style={{ width: `${quota.monthlyTokenLimit && quota.monthlyTokenLimit > 0 ? monthlyPercent : 0}%` }}
                />
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {loaded && !quota && (
        <div className="flex items-center gap-2 rounded-xl border border-border/60 bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
          <Zap className="h-3.5 w-3.5 text-emerald-500" />
          当前未启用配额限制，可直接查看下方套餐与账单。
        </div>
      )}

      {error && quota && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-700 dark:text-amber-300">
          <span>额度刷新失败，当前显示的是上次结果：{error}</span>
          <button type="button" className="font-medium underline-offset-2 hover:underline" onClick={refreshQuota}>
            重试
          </button>
        </div>
      )}

      <div id="billing-plans" className="scroll-mt-4">
        <BillingSection />
      </div>
    </div>
  )
}
