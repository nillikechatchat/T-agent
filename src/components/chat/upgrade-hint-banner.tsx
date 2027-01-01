'use client'

import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, ArrowUpRight, Sparkles, X } from 'lucide-react'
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

function dismissKey(id: string): string {
  return `upgrade-hint-dismissed:${id}`
}

export function UpgradeHintBanner({ refreshKey }: { refreshKey?: string | number }) {
  const [hint, setHint] = useState<UpgradeHint | null>(null)
  const [dismissed, setDismissed] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/billing/upgrade-hint', {
        credentials: 'same-origin',
        cache: 'no-store',
      })
      if (!res.ok) {
        setHint(null)
        return
      }
      const data = (await res.json()) as { hint?: UpgradeHint | null }
      const next = data.hint ?? null
      setHint(next)
      setDismissed(next ? sessionStorage.getItem(dismissKey(next.id)) === '1' : false)
    } catch {
      setHint(null)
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

  useEffect(() => {
    if (!hint || dismissed) return
    trackFunnelEvent('upgrade_hint_impression', { onceKey: hint.id })
  }, [hint, dismissed])

  if (!hint || dismissed) return null
  const style = STYLE[hint.tone]

  return (
    <div className={cn('mb-2 flex items-center gap-2.5 rounded-xl border px-3 py-2', style.box)}>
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
          window.location.assign('/?view=plans')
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
  )
}
