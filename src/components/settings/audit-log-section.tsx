'use client'

import { useState, useEffect, useCallback } from 'react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { ScrollText, Clock, ShieldAlert, RefreshCw, Download } from 'lucide-react'
import { AUDIT_FAILURE_ACTIONS } from '@/lib/audit-log-csv'

export interface AuditLogEntry {
  id: string
  agentId: string
  userId: string
  action: string
  resource: string
  details: string
  ipAddress: string
  userAgent: string
  createdAt: string
}

// 动作分类：用于着色与筛选
const ACTION_GROUPS: Array<{ prefix: string; label: string; className: string }> = [
  { prefix: 'auth.', label: '认证', className: 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20' },
  { prefix: 'user.', label: '用户', className: 'bg-violet-500/10 text-violet-600 dark:text-violet-400 border-violet-500/20' },
  { prefix: 'backup.', label: '备份', className: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20' },
  { prefix: 'agent.', label: '智能体', className: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20' },
  { prefix: 'evolution.', label: '进化', className: 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20' },
  { prefix: 'provider.', label: '服务商', className: 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border-cyan-500/20' },
]

const FAILURE_ACTIONS = new Set<string>(AUDIT_FAILURE_ACTIONS)

type TimeRange = 'all' | '24h' | '7d' | '30d'

const RANGE_LABELS: Array<{ value: TimeRange; label: string }> = [
  { value: 'all', label: '全部时间' },
  { value: '24h', label: '最近 24 小时' },
  { value: '7d', label: '最近 7 天' },
  { value: '30d', label: '最近 30 天' },
]

function sinceForRange(range: TimeRange, now: number = Date.now()): string | null {
  if (range === '24h') return new Date(now - 24 * 60 * 60 * 1000).toISOString()
  if (range === '7d') return new Date(now - 7 * 24 * 60 * 60 * 1000).toISOString()
  if (range === '30d') return new Date(now - 30 * 24 * 60 * 60 * 1000).toISOString()
  return null
}

function groupFor(action: string) {
  return ACTION_GROUPS.find((g) => action.startsWith(g.prefix))
    ?? { prefix: '', label: '其他', className: 'bg-muted text-muted-foreground border-border' }
}

function parseDetails(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw || '{}')
    return parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : {}
  } catch {
    return {}
  }
}

export function AuditLogSection() {
  const [logs, setLogs] = useState<AuditLogEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [group, setGroup] = useState<string>('all')
  const [onlyFailures, setOnlyFailures] = useState(false)
  const [range, setRange] = useState<TimeRange>('all')
  const [error, setError] = useState<string | null>(null)

  const buildParams = useCallback((limit: number): URLSearchParams => {
    const params = new URLSearchParams()
    params.set('limit', String(limit))
    if (onlyFailures) {
      params.set('failures', '1')
    } else if (group !== 'all') {
      params.set('actionPrefix', group)
    }
    const since = sinceForRange(range)
    if (since) params.set('since', since)
    return params
  }, [group, onlyFailures, range])

  const fetchLogs = useCallback(async () => {
    setError(null)
    try {
      // 审计日志仅管理员可读；非管理员会收到 403
      const data = await api<{ logs: AuditLogEntry[] }>(`/api/audit-logs?${buildParams(200).toString()}`)
      setLogs(data.logs || [])
    } catch (e) {
      const message = (e as Error).message
      setError(message)
      setLogs([])
      toast.error('加载审计日志失败', { description: message })
    } finally {
      setLoading(false)
    }
  }, [buildParams])

  useEffect(() => {
    // 筛选条件变化时重新加载：在异步回调中更新 state，避免在 effect 体内同步 setState
    let cancelled = false
    api<{ logs: AuditLogEntry[] }>(`/api/audit-logs?${buildParams(200).toString()}`)
      .then((data) => { if (!cancelled) setLogs(data.logs || []) })
      .catch((e: Error) => {
        if (cancelled) return
        setError(e.message)
        setLogs([])
        toast.error('加载审计日志失败', { description: e.message })
      })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [buildParams])

  const filtered = logs

  const handleExport = () => {
    const params = buildParams(5000)
    window.location.assign(`/api/audit-logs/export?${params.toString()}`)
  }

  if (loading) {
    return (
      <div className="space-y-3">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-16 w-full" />
        ))}
      </div>
    )
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <div>
          <CardTitle className="flex items-center gap-2">
            <ScrollText className="h-5 w-5" /> 审计日志
          </CardTitle>
          <CardDescription>
            记录登录、用户管理、备份恢复等安全相关操作，仅管理员可见
          </CardDescription>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="gap-1"
            onClick={handleExport}
          >
            <Download className="h-3.5 w-3.5" /> 导出 CSV
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="gap-1"
            onClick={() => {
              setLoading(true)
              void fetchLogs()
            }}
          >
            <RefreshCw className="h-3.5 w-3.5" /> 刷新
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <div className="flex flex-wrap items-center gap-2 mb-3">
          <Select value={group} onValueChange={setGroup} disabled={onlyFailures}>
            <SelectTrigger className="h-8 w-36 text-xs">
              <SelectValue placeholder="按类别筛选" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部类别</SelectItem>
              {ACTION_GROUPS.map((g) => (
                <SelectItem key={g.prefix} value={g.prefix}>{g.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={range} onValueChange={(value) => setRange(value as TimeRange)}>
            <SelectTrigger className="h-8 w-36 text-xs">
              <SelectValue placeholder="时间范围" />
            </SelectTrigger>
            <SelectContent>
              {RANGE_LABELS.map((item) => (
                <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            variant={onlyFailures ? 'default' : 'outline'}
            size="sm"
            className="h-8 gap-1 text-xs"
            onClick={() => setOnlyFailures((v) => !v)}
          >
            <ShieldAlert className="h-3.5 w-3.5" /> 仅失败事件
          </Button>
          <span className="ml-auto text-xs text-muted-foreground">
            共 {filtered.length} 条
          </span>
        </div>
        <ScrollArea className="h-[500px]">
          <div className="space-y-2">
            {error ? (
              <p className="text-sm text-rose-600 dark:text-rose-400 py-8 text-center">
                无法加载审计日志：{error}
              </p>
            ) : filtered.length === 0 ? (
              <p className="text-sm text-muted-foreground py-8 text-center">没有匹配的日志记录</p>
            ) : (
              filtered.map((log) => {
                const config = groupFor(log.action)
                const details = parseDetails(log.details)
                const isFailure = FAILURE_ACTIONS.has(log.action)
                return (
                  <div
                    key={log.id}
                    className={cn(
                      'flex items-start gap-3 rounded-lg border p-3',
                      isFailure ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30' : config.className
                    )}
                  >
                    <ShieldAlert className={cn('h-4 w-4 shrink-0 mt-0.5', !isFailure && 'opacity-40')} />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <Badge variant="outline" className={cn('h-4 text-[10px] px-1.5', config.className)}>
                          {config.label}
                        </Badge>
                        <span className="text-xs font-mono">{log.action}</span>
                        <span className="text-[10px] text-muted-foreground ml-auto flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {new Date(log.createdAt).toLocaleString('zh-CN')}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                        {log.resource && <span>资源：{log.resource}</span>}
                        {log.ipAddress && <span>IP：{log.ipAddress}</span>}
                        {log.userId && <span>操作者：{log.userId.slice(0, 8)}…</span>}
                      </div>
                      {Object.keys(details).length > 0 && (
                        <pre className="mt-1.5 overflow-x-auto rounded bg-background/60 px-2 py-1 text-[10px] font-mono text-muted-foreground">
                          {JSON.stringify(details)}
                        </pre>
                      )}
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </ScrollArea>
      </CardContent>
    </Card>
  )
}
