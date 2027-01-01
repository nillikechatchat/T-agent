'use client'

import { useState } from 'react'
import { AlertTriangle, Check, ChevronDown, ShieldAlert, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { PendingApprovalView } from '@/lib/hitl-pending'

const LEVEL_META: Record<string, { label: string; className: string }> = {
  medium: { label: '中风险', className: 'bg-amber-500/10 text-amber-700 dark:text-amber-300' },
  high: { label: '高风险', className: 'bg-rose-500/10 text-rose-700 dark:text-rose-300' },
  critical: { label: '严重风险', className: 'bg-rose-500/15 text-rose-700 dark:text-rose-300' },
}

type PendingApprovalDecisionHandler = (
  snapshotId: string,
  decision: 'approved' | 'rejected',
  allowAllForSession?: boolean
) => Promise<void>

function summarizeArgs(args: Record<string, unknown>): string {
  const entries = Object.entries(args)
  if (entries.length === 0) return '无参数'
  return entries
    .slice(0, 3)
    .map(([key, value]) => `${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`)
    .join(' · ')
    .slice(0, 160)
}

function formatExpiry(value: Date): string {
  const remaining = Math.max(0, new Date(value).getTime() - Date.now())
  const minutes = Math.ceil(remaining / 60_000)
  return minutes > 0 ? `${minutes} 分钟后过期` : '即将过期'
}

export function PendingApprovalPanel({
  approvals,
  onDecision,
}: {
  approvals: PendingApprovalView[]
  onDecision: PendingApprovalDecisionHandler
}) {
  const [expandedId, setExpandedId] = useState<string | null>(approvals[0]?.id ?? null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState('')

  const decide = async (
    approval: PendingApprovalView,
    decision: 'approved' | 'rejected',
    allowAllForSession = false
  ) => {
    setBusyId(approval.id)
    setError('')
    try {
      await onDecision(approval.id, decision, allowAllForSession)
    } catch (cause) {
      setError((cause as Error).message || '审批处理失败')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="mx-auto w-full max-w-4xl px-4 pb-2 sm:px-6">
      <div className="overflow-hidden rounded-2xl border border-amber-500/30 bg-amber-500/[0.06] shadow-sm">
        <div className="flex items-center gap-2 border-b border-amber-500/20 px-3 py-2">
          <ShieldAlert className="h-4 w-4 text-amber-600 dark:text-amber-400" />
          <span className="text-xs font-semibold text-amber-700 dark:text-amber-300">
            待审批工具调用
          </span>
          <span className="rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
            {approvals.length}
          </span>
          <span className="ml-auto text-[10px] text-muted-foreground">
            刷新页面后仍可在此恢复处理
          </span>
        </div>

        <div className="max-h-48 divide-y divide-amber-500/15 overflow-y-auto">
          {approvals.map((approval) => {
            const expanded = expandedId === approval.id
            const meta = LEVEL_META[approval.approvalLevel] ?? LEVEL_META.medium
            const busy = busyId === approval.id
            return (
              <div key={approval.id} className="px-3 py-2">
                <button
                  type="button"
                  className="flex w-full items-center gap-2 text-left"
                  onClick={() => setExpandedId(expanded ? null : approval.id)}
                >
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                  <span className="truncate font-mono text-xs font-semibold">
                    {approval.pendingToolCall.name}
                  </span>
                  <span className={cn('rounded-full px-1.5 py-0.5 text-[10px] font-medium', meta.className)}>
                    {meta.label}
                  </span>
                  <span className="truncate text-[11px] text-muted-foreground">
                    {summarizeArgs(approval.pendingToolCall.args)}
                  </span>
                  <span className="ml-auto hidden shrink-0 text-[10px] text-muted-foreground sm:inline">
                    {formatExpiry(approval.expiresAt)}
                  </span>
                  <ChevronDown className={cn('h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform', expanded && 'rotate-180')} />
                </button>

                {expanded && (
                  <div className="mt-2 space-y-2 rounded-xl border border-amber-500/20 bg-background/70 p-2">
                    <div>
                      <div className="text-[10px] font-medium text-muted-foreground">调用参数</div>
                      <pre className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-muted/50 p-2 font-mono text-[10px] text-foreground/80">
                        {JSON.stringify(approval.pendingToolCall.args, null, 2)}
                      </pre>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button size="sm" className="h-7 gap-1 px-2.5 text-[11px]" disabled={busy} onClick={() => void decide(approval, 'approved')}>
                        <Check className="h-3 w-3" />
                        {busy ? '处理中…' : '批准并继续'}
                      </Button>
                      <Button size="sm" variant="outline" className="h-7 px-2.5 text-[11px]" disabled={busy} onClick={() => void decide(approval, 'approved', true)}>
                        当前会话全部允许
                      </Button>
                      <Button size="sm" variant="outline" className="h-7 gap-1 px-2.5 text-[11px] text-rose-600 hover:text-rose-700 dark:text-rose-400" disabled={busy} onClick={() => void decide(approval, 'rejected')}>
                        <X className="h-3 w-3" />
                        拒绝
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>

        {error && (
          <div className="border-t border-rose-500/20 bg-rose-500/10 px-3 py-1.5 text-[11px] text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}
      </div>
    </div>
  )
}
