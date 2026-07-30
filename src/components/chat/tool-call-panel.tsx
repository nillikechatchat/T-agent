'use client'

import { useState } from 'react'
import { cn } from '@/lib/utils'
import { Loader2, Check, X, Wrench, ChevronDown, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'

export interface ToolCallItem {
  tool: string
  args: Record<string, unknown>
  result?: unknown
  callId?: string
}

function isFailedResult(result: unknown): boolean {
  if (result == null) return false
  if (typeof result === 'string') {
    return /error|failed|exception/i.test(result)
  }
  if (typeof result === 'object') {
    const r = result as Record<string, unknown>
    return r.error !== undefined || r.status === 'error' || r.ok === false
  }
  return false
}

type ToolStatus = { type: 'pending' | 'success' | 'failed'; icon: 'spinner' | 'success' | 'failed' }

function getToolStatus(toolCall: ToolCallItem): ToolStatus {
  if (toolCall.result === undefined) {
    return { type: 'pending', icon: 'spinner' }
  }
  if (isFailedResult(toolCall.result)) {
    return { type: 'failed', icon: 'failed' }
  }
  return { type: 'success', icon: 'success' }
}

function getArgsSummary(args: Record<string, unknown>): string {
  const mainKeys = ['query', 'code', 'command', 'path', 'url', 'file', 'name', 'input', 'content']
  for (const key of mainKeys) {
    if (key in args && typeof args[key] === 'string') {
      const val = args[key] as string
      return val.length > 40 ? val.slice(0, 40) + '...' : val
    }
  }
  for (const [, val] of Object.entries(args)) {
    if (typeof val === 'string') {
      return val.length > 40 ? val.slice(0, 40) + '...' : val
    }
  }
  const keys = Object.keys(args)
  return keys.length > 0 ? `{${keys.join(', ')}}` : ''
}

function getHITLSnapshotId(result: unknown): string | undefined {
  if (!result || typeof result !== 'object') return undefined
  const snapshotId = (result as Record<string, unknown>).hitlSnapshotId
  return typeof snapshotId === 'string' ? snapshotId : undefined
}

function ToolCallRow({
  toolCall,
  onHITLDecision,
}: {
  toolCall: ToolCallItem
  onHITLDecision?: (snapshotId: string, decision: 'approved' | 'rejected', allowAllForSession?: boolean) => Promise<void>
}) {
  const [expanded, setExpanded] = useState(false)
  const [deciding, setDeciding] = useState(false)
  const status = getToolStatus(toolCall)
  const summary = getArgsSummary(toolCall.args)
  const hitlSnapshotId = getHITLSnapshotId(toolCall.result)

  const decide = async (decision: 'approved' | 'rejected', allowAllForSession = false) => {
    if (!hitlSnapshotId || !onHITLDecision) return
    setDeciding(true)
    try {
      await onHITLDecision(hitlSnapshotId, decision, allowAllForSession)
    } finally {
      setDeciding(false)
    }
  }

  return (
    <div className="rounded border border-border/40 bg-background/30">
      <button
        onClick={() => setExpanded(!expanded)}
        className="flex w-full items-center gap-1.5 px-2 py-1 text-left hover:bg-muted/40 transition-colors"
      >
        {status.icon === 'spinner' ? (
          <Loader2 className="h-3 w-3 shrink-0 animate-spin text-amber-500" />
        ) : status.icon === 'success' ? (
          <Check className="h-3 w-3 shrink-0 text-emerald-500" />
        ) : (
          <X className="h-3 w-3 shrink-0 text-rose-500" />
        )}
        <span className="text-[11px] font-mono font-semibold text-foreground/90 shrink-0">
          {toolCall.tool}
        </span>
        {summary && (
          <span className="text-[10px] text-muted-foreground truncate flex-1 min-w-0 font-mono">
            {summary}
          </span>
        )}
        <ChevronRight className={cn(
          'h-3 w-3 text-muted-foreground transition-transform shrink-0',
          expanded && 'rotate-90'
        )} />
      </button>
      <div className={cn(
        'grid transition-[grid-template-rows] duration-200 ease-out',
        expanded ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
      )}>
        <div className="overflow-hidden">
          <div className="px-2 py-1 space-y-1 border-t border-border/40">
            {Object.keys(toolCall.args).length > 0 && (
              <div className="text-[10px] font-mono">
                <div className="text-muted-foreground">参数</div>
                <pre className="mt-0.5 whitespace-pre-wrap break-all text-foreground/70">
                  {JSON.stringify(toolCall.args, null, 2)}
                </pre>
              </div>
            )}
            {toolCall.result !== undefined && (
              <div className="text-[10px] font-mono">
                <div className="text-muted-foreground">结果</div>
                <pre className={cn(
                  'mt-0.5 whitespace-pre-wrap break-all',
                  status.type === 'failed'
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                )}>
                  {typeof toolCall.result === 'string'
                    ? toolCall.result
                    : JSON.stringify(toolCall.result, null, 2)}
                </pre>
              </div>
            )}
            {hitlSnapshotId && onHITLDecision && (
              <div className="flex items-center gap-2 pt-1">
                <span className="text-[10px] text-amber-600 dark:text-amber-400">等待审批</span>
                <Button size="sm" className="h-6 px-2 text-[10px]" disabled={deciding} onClick={() => decide('approved')}>
                  {deciding ? '处理中…' : '批准并继续'}
                </Button>
                <Button size="sm" variant="outline" className="h-6 px-2 text-[10px]" disabled={deciding} onClick={() => decide('approved', true)}>
                  当前会话全部允许
                </Button>
                <Button size="sm" variant="outline" className="h-6 px-2 text-[10px]" disabled={deciding} onClick={() => decide('rejected')}>
                  拒绝
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

export function ToolCallPanel({
  toolCalls,
  onHITLDecision,
}: {
  toolCalls: ToolCallItem[]
  onHITLDecision?: (snapshotId: string, decision: 'approved' | 'rejected', allowAllForSession?: boolean) => Promise<void>
}) {
  const [collapsed, setCollapsed] = useState(true)

  if (!toolCalls || toolCalls.length === 0) return null

  const total = toolCalls.length
  const completed = toolCalls.filter(tc => tc.result !== undefined).length
  const failed = toolCalls.filter(tc => isFailedResult(tc.result)).length
  const pending = total - completed

  const summaryText = pending > 0
    ? `${completed}/${total} 进行中`
    : failed > 0
      ? `${completed - failed}/${total} 完成`
      : `${total} 完成`

  const summaryColor = pending > 0
    ? 'text-amber-600 dark:text-amber-400'
    : failed > 0
      ? 'text-rose-600 dark:text-rose-400'
      : 'text-emerald-600 dark:text-emerald-400'

  return (
    <div className="mb-2 rounded-lg border border-amber-500/20 bg-amber-500/5 overflow-hidden">
      <button
        onClick={() => setCollapsed(!collapsed)}
        className="flex w-full items-center gap-1.5 px-2.5 py-1.5 text-left hover:bg-amber-500/10 transition-colors"
      >
        <Wrench className="h-3 w-3 text-amber-500 shrink-0" />
        <span className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
          工具调用（{total}）
        </span>
        <span className={cn('text-[10px] ml-1', summaryColor)}>
          {summaryText}
        </span>
        <ChevronDown className={cn(
          'h-3 w-3 text-muted-foreground transition-transform ml-auto',
          collapsed && '-rotate-90'
        )} />
      </button>
      <div className={cn(
        'grid transition-[grid-template-rows] duration-200 ease-out',
        collapsed ? 'grid-rows-[0fr]' : 'grid-rows-[1fr]'
      )}>
        <div className="overflow-hidden">
          <div className="px-2.5 pb-2 pt-0.5 space-y-1">
            {toolCalls.map((tc, i) => (
              <ToolCallRow key={i} toolCall={tc} onHITLDecision={onHITLDecision} />
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
