'use client'

import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, ArrowUpRight, ChevronDown, ChevronUp, Sparkles, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { trackFunnelEvent } from '@/lib/funnel-client'

interface UpgradeHint {
  id: string
  tone: 'error' | 'warning' | 'info'
  title: string
  desc: string
  planId: string
  planName: string
  priceCny: number
  cta: string
}

const STYLE: Record<UpgradeHint['tone'], { box: string; icon: string }> = {
  error: {
    box: 'border-rose-500/30 bg-rose-500/10',
    icon: 'bg-rose-500/15 text-rose-600 dark:text-rose-300',
  },
  warning: {
    box: 'border-amber-500/30 bg-amber-500/10',
    icon: 'bg-amber-500/15 text-amber-600 dark:text-amber-300',
  },
  info: {
    box: 'border-emerald-500/25 bg-emerald-500/8',
    icon: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300',
  },
}

interface BillingUsage {
  month: string
  totalTokens: number | null
  totalCost: number | null
  runs: number | null
  dailyTokens: number | null
  dailyTokensLimit: number | null
  dailyCost: number | null
  dailyCostLimit: number | null
  monthlyTokensUsed: number | null
  monthlyTokensLimit: number | null
  resetAt: string | null
  planId: string | null
  planName: string | null
}

interface BillingUpgrade {
  planId: string
  planName: string
  priceCny: number
  purchasable: boolean
  currentPlanPurchasable: boolean
}

interface BillingSnapshot {
  hint: UpgradeHint | null
  usage: BillingUsage | null
  upgrade: BillingUpgrade | null
  paymentsEnabled: boolean
}

function formatLimit(value: number | null): string {
  if (value === null || value <= 0) return '不限'
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`
  return String(value)
}

function ratioPercent(used: number | null, limit: number | null): number | null {
  if (used === null || limit === null || limit <= 0) return null
  return Math.min(100, Math.round((used / limit) * 100))
}

function dismissKey(id: string): string {
  return `upgrade-hint-dismissed:${id}`
}

export function UpgradeHintBanner({ refreshKey }: { refreshKey?: string | number }) {
  const [snapshot, setSnapshot] = useState<BillingSnapshot | null>(null)
  const [dismissed, setDismissed] = useState(false)
  const [expanded, setExpanded] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/billing/upgrade-hint', {
        credentials: 'same-origin',
        cache: 'no-store',
      })
      if (!res.ok) {
        setSnapshot(null)
        return
      }
      const data = (await res.json()) as Partial<BillingSnapshot>
      const next = data.hint ?? null
      setSnapshot({
        hint: next,
        usage: data.usage ?? null,
        upgrade: data.upgrade ?? null,
        paymentsEnabled: Boolean(data.paymentsEnabled),
      })
      setDismissed(next ? sessionStorage.getItem(dismissKey(next.id)) === '1' : false)
    } catch {
      setSnapshot(null)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load, refreshKey])

  useEffect(() => {
    const onFocus = () => void load()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [load])

  const hint = snapshot?.hint ?? null
  useEffect(() => {
    if (!hint || dismissed) return
    trackFunnelEvent('upgrade_hint_impression', { onceKey: hint.id })
  }, [hint, dismissed])

  const usage = snapshot?.usage ?? null
  const tokenPct = ratioPercent(usage?.dailyTokens ?? null, usage?.dailyTokensLimit ?? null)
  const costPct = ratioPercent(usage?.dailyCost ?? null, usage?.dailyCostLimit ?? null)
  const monthlyPct = ratioPercent(usage?.monthlyTokensUsed ?? null, usage?.monthlyTokensLimit ?? null)
  const hasUsageCard = Boolean(usage && (usage.planName || usage.totalTokens !== null || tokenPct !== null || costPct !== null || monthlyPct !== null))
  const showHint = Boolean(hint && !dismissed)
  if (!showHint && !hasUsageCard) return null
  const style = hint ? STYLE[hint.tone] : STYLE.info

  return (
    <div className="mb-2 space-y-1.5">
      {showHint && hint && (
        <div className={cn('flex items-center gap-2.5 rounded-xl border px-3 py-2', style.box)}>
          <span className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-lg', style.icon)}>
            {hint.tone === 'error' ? <AlertTriangle className="h-3.5 w-3.5" /> : <Sparkles className="h-3.5 w-3.5" />}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[11px] font-semibold">{hint.title}</p>
            <p className="truncate text-[10px] text-muted-foreground">{hint.desc}</p>
          </div>
          <Button
            size="sm"
            variant="outline"
            className="h-7 shrink-0 rounded-lg bg-background/70 px-2 text-[10px]"
            onClick={() => {
              trackFunnelEvent('upgrade_hint_click', { onceKey: hint.id })
              window.location.assign(hint.cta === '联系管理员' ? '/?view=settings&tab=billing' : '/?view=plans')
            }}
          >
            {hint.cta}
            <ArrowUpRight className="ml-0.5 h-3 w-3" />
          </Button>
          <button
            type="button"
            aria-label="关闭升级提示"
            className="shrink-0 rounded p-0.5 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-emerald-500/40"
            onClick={() => {
              sessionStorage.setItem(dismissKey(hint.id), '1')
              setDismissed(true)
            }}
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {hasUsageCard && usage && (
        <div className="rounded-xl border border-border/60 bg-muted/20 px-3 py-1.5">
          <button
            type="button"
            onClick={() => setExpanded((current) => !current)}
            className="flex w-full items-center gap-2 text-left outline-none"
          >
            <span className="text-[10px] font-medium text-muted-foreground">
              当前套餐
              {usage.planName ? ` · ${usage.planName}` : ''}
              {usage.totalTokens !== null ? ` · 本月 ${usage.totalTokens.toLocaleString()} tokens` : ''}
              {usage.totalCost !== null && usage.totalCost > 0 ? ` · ¥${usage.totalCost.toFixed(2)}` : ''}
            </span>
            <span className="ml-auto flex items-center gap-1 text-[10px] text-muted-foreground">
              {tokenPct !== null || costPct !== null || monthlyPct !== null
                ? `日 ${Math.max(tokenPct ?? 0, costPct ?? 0)}% · 月 ${monthlyPct ?? 0}%`
                : '用量明细'}
              {expanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
            </span>
          </button>
          {expanded && (
            <div className="mt-1.5 grid gap-1.5 border-t border-border/50 pt-1.5 text-[10px] text-muted-foreground sm:grid-cols-3">
              <div>
                日 token：{usage.dailyTokens?.toLocaleString() ?? '—'} / {formatLimit(usage.dailyTokensLimit)}
                {tokenPct !== null ? ` (${tokenPct}%)` : ''}
              </div>
              <div>
                日费用：¥{(usage.dailyCost ?? 0).toFixed(2)} / {usage.dailyCostLimit && usage.dailyCostLimit > 0 ? `¥${usage.dailyCostLimit}` : '不限'}
                {costPct !== null ? ` (${costPct}%)` : ''}
              </div>
              <div>
                月 token：{usage.monthlyTokensUsed?.toLocaleString() ?? '—'} / {formatLimit(usage.monthlyTokensLimit)}
                {monthlyPct !== null ? ` (${monthlyPct}%)` : ''}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
