'use client'

import { useCallback, useEffect, useState } from 'react'
import { Download, RefreshCw, Wallet } from 'lucide-react'
import { api } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

interface BillingPlan {
  id: string
  name: string
  dailyTokenLimit: number
  dailyCostLimit: number
  monthlyTokenLimit: number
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

function formatLimit(value: number): string {
  if (value <= 0) return '不限'
  return value.toLocaleString()
}

export function BillingSection() {
  const [summary, setSummary] = useState<BillingSummary | null>(null)
  const [plans, setPlans] = useState<BillingPlan[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const data = await api<{ summary: BillingSummary; plans: BillingPlan[] }>('/api/billing')
      setSummary(data.summary)
      setPlans(data.plans || [])
    } catch (e) {
      setError((e as Error).message || '加载账单失败')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const currentPlan = summary?.plan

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

        {!error && summary && (
          <>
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
              <div className="flex flex-wrap gap-2">
                {plans.map((plan) => (
                  <span
                    key={plan.id}
                    className={
                      plan.id === currentPlan?.id
                        ? 'rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300'
                        : 'rounded-full border border-border px-2.5 py-1 text-[11px] text-muted-foreground'
                    }
                  >
                    {plan.name}
                  </span>
                ))}
              </div>
            )}
          </>
        )}

        {loading && !summary && (
          <div className="h-24 animate-pulse rounded-xl bg-muted/40" />
        )}
      </CardContent>
    </Card>
  )
}
