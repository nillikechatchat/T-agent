'use client'

import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  Gauge,
  Sparkles,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  QUOTA_EXCEEDED_EVENT,
  type QuotaExceededDetail,
} from '@/lib/quota-events'
import { useAppStore } from '@/lib/store'

function formatNumber(value: number): string {
  return Number(value || 0).toLocaleString('zh-CN')
}

function percent(used: number, limit: number): number {
  if (limit <= 0) return 0
  return Math.min(100, Math.round((used / limit) * 100))
}

export function QuotaUpgradeDialog() {
  const { setView } = useAppStore()
  const [open, setOpen] = useState(false)
  const [detail, setDetail] = useState<QuotaExceededDetail | null>(null)

  useEffect(() => {
    const handleQuotaExceeded = (event: Event) => {
      const customEvent = event as CustomEvent<QuotaExceededDetail>
      setDetail(customEvent.detail || { message: '当前套餐额度已用尽' })
      setOpen(true)
    }
    window.addEventListener(QUOTA_EXCEEDED_EVENT, handleQuotaExceeded)
    return () => window.removeEventListener(QUOTA_EXCEEDED_EVENT, handleQuotaExceeded)
  }, [])

  const quota = detail?.quota
  const metrics = quota
    ? [
        quota.tokensLimit > 0
          ? {
              label: '今日 token',
              value: `${formatNumber(quota.tokensUsed)} / ${formatNumber(quota.tokensLimit)}`,
              percent: percent(quota.tokensUsed, quota.tokensLimit),
            }
          : null,
        quota.costLimit > 0
          ? {
              label: '今日费用',
              value: `¥${Number(quota.costUsed || 0).toFixed(2)} / ¥${quota.costLimit}`,
              percent: percent(quota.costUsed, quota.costLimit),
            }
          : null,
        (quota.monthlyTokenLimit ?? 0) > 0
          ? {
              label: '本月 token',
              value: `${formatNumber(quota.monthlyTokensUsed ?? 0)} / ${formatNumber(quota.monthlyTokenLimit ?? 0)}`,
              percent: percent(quota.monthlyTokensUsed ?? 0, quota.monthlyTokenLimit ?? 0),
            }
          : null,
      ].filter((item): item is { label: string; value: string; percent: number } => Boolean(item))
    : []

  const handleUpgrade = () => {
    setOpen(false)
    setView('plans')
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="overflow-hidden p-0 sm:max-w-md">
        <div className="relative border-b border-border bg-gradient-to-br from-rose-500/12 via-amber-500/8 to-background px-5 py-5">
          <div className="pointer-events-none absolute -right-10 -top-12 h-32 w-32 rounded-full bg-rose-500/10 blur-2xl" />
          <DialogHeader>
            <div className="mb-1 flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-rose-500 to-amber-500 text-white shadow-lg shadow-rose-500/20">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <DialogTitle className="text-base">当前套餐额度已用尽</DialogTitle>
            <DialogDescription className="text-xs leading-relaxed">
              {detail?.message || '升级套餐或等待额度重置后即可继续使用。'}
            </DialogDescription>
          </DialogHeader>
        </div>

        <div className="space-y-3 px-5 py-4">
          {quota?.planName && (
            <div className="flex items-center justify-between rounded-xl border border-border/60 bg-muted/20 px-3 py-2 text-xs">
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <Gauge className="h-3.5 w-3.5 text-emerald-500" />
                当前套餐
              </span>
              <span className="font-medium">{quota.planName}</span>
            </div>
          )}

          {metrics.length > 0 && (
            <div className="space-y-2.5 rounded-xl border border-border/60 p-3">
              {metrics.map((metric) => (
                <div key={metric.label}>
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-muted-foreground">{metric.label}</span>
                    <span className="font-medium tabular-nums">{metric.value}</span>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
                    <div
                      className={
                        metric.percent >= 100
                          ? 'h-full rounded-full bg-rose-500'
                          : 'h-full rounded-full bg-amber-500'
                      }
                      style={{ width: `${metric.percent}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}

          {quota?.resetAt && (
            <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
              <CalendarClock className="h-3.5 w-3.5" />
              <span>当前配额窗口将于 {new Date(quota.resetAt).toLocaleString('zh-CN')} 重置</span>
            </div>
          )}

          <div className="flex items-start gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/8 px-3 py-2.5 text-[11px] leading-relaxed text-emerald-800 dark:text-emerald-300">
            <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>升级套餐可立即恢复使用，并解锁更高额度与更多高级能力。</span>
          </div>
        </div>

        <DialogFooter className="border-t border-border px-5 py-3">
          <Button variant="outline" onClick={() => setOpen(false)}>
            稍后再说
          </Button>
          <Button onClick={handleUpgrade} className="bg-gradient-to-r from-emerald-600 to-teal-600 text-white">
            查看套餐与升级
            <ArrowRight className="h-4 w-4" />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
