'use client'

import { useEffect, useState, useCallback, useMemo } from 'react'
import { useAppStore, ViewKey } from '@/lib/store'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Separator } from '@/components/ui/separator'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import {
  Bell,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  MessageSquare,
  CheckSquare,
  BarChart3,
  Bot,
  Clock,
  Check,
  Inbox,
  X,
  Search,
  CreditCard,
  ArrowUpRight,
} from 'lucide-react'

interface Notification {
  id: string
  type: 'task' | 'alert' | 'chat' | 'system' | 'billing'
  title: string
  desc: string
  time: string
  agentName?: string
  agentType?: string
  agentId?: string
  severity: 'info' | 'success' | 'warning' | 'error'
  actionView?: ViewKey
  actionId?: string
}

interface NotifData {
  notifications: Notification[]
  summary: {
    total: number
    unread: number
    agentCount: number
    activeTaskCount: number
    runsToday: number
    recentActivity?: number
  }
}

const SEVERITY_META = {
  success: { icon: CheckCircle2, color: 'text-emerald-500', bg: 'bg-emerald-500/10', ring: 'ring-emerald-500/20' },
  error: { icon: XCircle, color: 'text-rose-500', bg: 'bg-rose-500/10', ring: 'ring-rose-500/20' },
  warning: { icon: AlertTriangle, color: 'text-amber-500', bg: 'bg-amber-500/10', ring: 'ring-amber-500/20' },
  info: { icon: Bell, color: 'text-cyan-500', bg: 'bg-cyan-500/10', ring: 'ring-cyan-500/20' },
} as const

const TYPE_ICON = {
  task: CheckSquare,
  alert: AlertTriangle,
  chat: MessageSquare,
  system: Bell,
  billing: CreditCard,
} as const

function formatRelativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const s = Math.floor(diff / 1000)
  if (s < 60) return '刚刚'
  const m = Math.floor(s / 60)
  if (m < 60) return `${m} 分钟前`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h} 小时前`
  const d = Math.floor(h / 24)
  return `${d} 天前`
}

export function NotificationsPopover() {
  const { setView, setSelectedAgentId, setSelectedConversationId } = useAppStore()
  const [open, setOpen] = useState(false)
  const [data, setData] = useState<NotifData | null>(null)
  const [loading, setLoading] = useState(false)
  const [readIds, setReadIds] = useState<Set<string>>(new Set())
  const [sseStatus, setSseStatus] = useState<'connecting' | 'connected' | 'disconnected'>('connecting')
  const [typeFilter, setTypeFilter] = useState<'all' | 'task' | 'alert' | 'chat' | 'billing'>('all')
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(new Set())
  const [agentFilter, setAgentFilter] = useState<string>('all')
  const [searchQuery, setSearchQuery] = useState('')

  const fetchData = useCallback(async () => {
    setLoading(true)
    try {
      const d = await api<NotifData & { dismissedIds?: string[] }>('/api/notifications')
      setData(d)
      if (d.dismissedIds) setDismissedIds(new Set(d.dismissedIds))
    } catch {
      setData(null)
    } finally {
      setLoading(false)
    }
  }, [])

  // SSE 实时推送（每 15s）+ 初次加载兜底
  useEffect(() => {
    // 先用 REST 拉取一次（立即展示）
    fetchData()

    let es: EventSource | null = null
    let pollTimer: ReturnType<typeof setInterval> | null = null

    try {
      es = new EventSource('/api/notifications/stream')
      es.addEventListener('connected', () => {
        setSseStatus('connected')
      })
      es.addEventListener('notifications', (e) => {
        try {
          const payload = JSON.parse(e.data) as NotifData & { timestamp?: string; dismissedIds?: string[] }
          if (payload.notifications && payload.summary) {
            setData(payload)
            if (payload.dismissedIds) setDismissedIds(new Set(payload.dismissedIds))
            setLoading(false)
            setSseStatus('connected')
          }
        } catch {}
      })
      es.onerror = () => {
        setSseStatus('disconnected')
        // SSE 断开后降级为轮询
        es?.close()
        es = null
        if (!pollTimer) {
          pollTimer = setInterval(fetchData, 30000)
        }
      }
    } catch {
      setSseStatus('disconnected')
      // EventSource 不支持，降级轮询
      pollTimer = setInterval(fetchData, 30000)
    }

    return () => {
      es?.close()
      if (pollTimer) clearInterval(pollTimer)
    }
  }, [fetchData])

  // 打开时刷新（REST 立即拉取最新）
  useEffect(() => {
    if (open) fetchData()
  }, [open, fetchData])

  const handleClick = useCallback((n: Notification) => {
    setReadIds((prev) => new Set(prev).add(n.id))
    setOpen(false)
    if (n.actionView === 'chat' && n.type === 'chat' && n.actionId) {
      if (n.agentId) setSelectedAgentId(n.agentId)
      setSelectedConversationId(n.actionId)
      setView('chat')
    } else if (n.actionView) {
      setView(n.actionView)
    }
  }, [setView, setSelectedAgentId, setSelectedConversationId])

  const markAllRead = useCallback(() => {
    if (!data) return
    setReadIds(new Set(data.notifications.map((n) => n.id)))
  }, [data])

  const handleDismiss = useCallback(async (e: React.MouseEvent, id: string) => {
    e.stopPropagation()
    setDismissedIds((prev) => new Set(prev).add(id))
    // 持久化到后端
    try {
      await api('/api/notifications/dismiss', { method: 'POST', body: JSON.stringify({ id }) })
    } catch {
      // 后端失败不影响前端体验
    }
  }, [])

  const unreadCount = data?.notifications.filter((n) => !readIds.has(n.id) && !dismissedIds.has(n.id) && (n.severity === 'error' || n.severity === 'warning')).length ?? 0
  const hasUnread = unreadCount > 0

  // 按类型 + 智能体 + 关键词筛选 + 排除已删除的通知
  const filteredNotifications = useMemo(() => {
    if (!data) return []
    let result = data.notifications.filter((n) => !dismissedIds.has(n.id))
    if (typeFilter !== 'all') result = result.filter((n) => n.type === typeFilter)
    if (agentFilter !== 'all') result = result.filter((n) => n.agentName === agentFilter)
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase()
      result = result.filter((n) =>
        n.title.toLowerCase().includes(q) ||
        n.desc.toLowerCase().includes(q) ||
        (n.agentName?.toLowerCase().includes(q) ?? false)
      )
    }
    return result
  }, [data, typeFilter, agentFilter, dismissedIds, searchQuery])

  // 各类型计数（排除已删除，但不受类型/智能体筛选影响）
  const typeCounts = useMemo(() => {
    if (!data) return { all: 0, task: 0, alert: 0, chat: 0, billing: 0 }
    const visible = data.notifications.filter((n) => !dismissedIds.has(n.id) && (agentFilter === 'all' || n.agentName === agentFilter))
    const counts = { all: visible.length, task: 0, alert: 0, chat: 0, billing: 0 }
    for (const n of visible) {
      if (n.type === 'task') counts.task++
      else if (n.type === 'alert') counts.alert++
      else if (n.type === 'chat') counts.chat++
      else if (n.type === 'billing') counts.billing++
    }
    return counts
  }, [data, dismissedIds, agentFilter])

  // 智能体列表（从通知中提取，去重）
  const agentList = useMemo(() => {
    if (!data) return []
    const names = new Set<string>()
    for (const n of data.notifications) {
      if (n.agentName && !dismissedIds.has(n.id)) names.add(n.agentName)
    }
    return Array.from(names)
  }, [data, dismissedIds])

  const SSE_STATUS_META = {
    connected: { color: 'bg-emerald-500', label: '实时', textColor: 'text-emerald-600 dark:text-emerald-400', bgColor: 'bg-emerald-500/10' },
    connecting: { color: 'bg-amber-500', label: '连接中', textColor: 'text-amber-600 dark:text-amber-400', bgColor: 'bg-amber-500/10' },
    disconnected: { color: 'bg-muted-foreground', label: '已断开', textColor: 'text-muted-foreground', bgColor: 'bg-muted' },
  } as const
  const sseMeta = SSE_STATUS_META[sseStatus]

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="icon" className="h-9 w-9 relative shrink-0 group">
          <Bell className="h-4 w-4 transition-transform group-hover:rotate-12" />
          {/* SSE 连接状态指示点 */}
          <span
            className={cn('absolute -left-0.5 -top-0.5 h-2 w-2 rounded-full ring-2 ring-background', sseMeta.color, sseStatus === 'connected' && 'pulse-ring')}
            title={sseStatus === 'connected' ? '实时连接' : sseStatus === 'connecting' ? '连接中' : '已断开'}
          />
          {hasUnread && (
            <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white pulse-ring">
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[380px] p-0" align="end" sideOffset={8}>
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 text-white">
              <Bell className="h-3.5 w-3.5" />
            </div>
            <div>
              <div className="text-sm font-semibold flex items-center gap-1.5">
                通知中心
                <span className={cn('inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[9px] font-medium', sseMeta.bgColor, sseMeta.textColor)}>
                  <span className={cn('h-1.5 w-1.5 rounded-full', sseMeta.color, sseStatus === 'connected' && 'animate-pulse')} />
                  {sseMeta.label}
                </span>
              </div>
              <div className="text-[10px] text-muted-foreground">
                {data ? `${data.summary.agentCount} 智能体 · ${data.summary.activeTaskCount} 活跃任务 · 今日 ${data.summary.runsToday} 次运行` : '加载中…'}
              </div>
            </div>
          </div>
          {hasUnread && (
            <Button variant="ghost" size="sm" className="h-7 gap-1 text-xs text-muted-foreground" onClick={markAllRead}>
              <Check className="h-3 w-3" />
              全部已读
            </Button>
          )}
        </div>

        {/* 关键词搜索 */}
        {data && data.notifications.length > 0 && (
          <div className="relative px-3 pb-2">
            <Search className="pointer-events-none absolute left-5 top-1/2 h-3 w-3 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜索通知标题、描述或智能体…"
              className="h-7 w-full rounded-md border border-input bg-background pl-7 pr-7 text-[11px] placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                aria-label="清除搜索"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        )}

        {/* 类型筛选标签 */}
        {data && data.notifications.length > 0 && (
          <div className="flex items-center gap-1 border-b border-border px-2 py-1.5 flex-wrap">
            {([
              { key: 'all', label: '全部', count: typeCounts.all, color: '' },
              { key: 'task', label: '任务', count: typeCounts.task, color: 'text-amber-600 dark:text-amber-400' },
              { key: 'alert', label: '告警', count: typeCounts.alert, color: 'text-rose-600 dark:text-rose-400' },
              { key: 'chat', label: '会话', count: typeCounts.chat, color: 'text-cyan-600 dark:text-cyan-400' },
              { key: 'billing', label: '账单', count: typeCounts.billing, color: 'text-violet-600 dark:text-violet-400' },
            ] as const).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setTypeFilter(tab.key)}
                className={cn(
                  'flex items-center gap-1 rounded-md px-2 py-1 text-[10px] font-medium transition-colors',
                  typeFilter === tab.key
                    ? 'bg-primary text-primary-foreground'
                    : cn('text-muted-foreground hover:bg-muted hover:text-foreground', tab.color)
                )}
              >
                {tab.label}
                <span className={cn(
                  'rounded-full px-1 text-[9px] tabular-nums',
                  typeFilter === tab.key ? 'bg-primary-foreground/20' : 'bg-muted'
                )}>
                  {tab.count}
                </span>
              </button>
            ))}
            {/* 智能体筛选 */}
            {agentList.length > 0 && (
              <div className="ml-auto flex items-center gap-1">
                <Bot className="h-3 w-3 text-muted-foreground" />
                <select
                  value={agentFilter}
                  onChange={(e) => setAgentFilter(e.target.value)}
                  className="h-6 rounded-md border border-border bg-background px-1.5 text-[10px] text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring cursor-pointer"
                >
                  <option value="all">全部智能体</option>
                  {agentList.map((name) => (
                    <option key={name} value={name}>{name}</option>
                  ))}
                </select>
              </div>
            )}
          </div>
        )}

        <ScrollArea className="max-h-[420px]">
          {loading && !data ? (
            <div className="space-y-2 p-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="flex gap-3 p-2">
                  <div className="h-8 w-8 shrink-0 animate-pulse rounded-lg bg-muted" />
                  <div className="flex-1 space-y-1.5">
                    <div className="h-3 w-3/4 animate-pulse rounded bg-muted" />
                    <div className="h-2.5 w-1/2 animate-pulse rounded bg-muted" />
                  </div>
                </div>
              ))}
            </div>
          ) : !data || data.notifications.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted empty-float">
                <Inbox className="h-6 w-6 text-muted-foreground" />
              </div>
              <div className="text-sm font-medium">暂无通知</div>
              <div className="text-xs text-muted-foreground">最近 24 小时没有新动态</div>
            </div>
          ) : filteredNotifications.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted">
                <Inbox className="h-6 w-6 text-muted-foreground" />
              </div>
              <div className="text-sm font-medium">该类型暂无通知</div>
              <div className="text-xs text-muted-foreground">切换其他类型查看</div>
            </div>
          ) : (
            <div className="py-1">
              {filteredNotifications.map((n, idx) => {
                const sev = SEVERITY_META[n.severity]
                const SevIcon = sev.icon
                const TypeIcon = TYPE_ICON[n.type]
                const isRead = readIds.has(n.id)
                return (
                  <div key={n.id} className="group/item relative">
                    {idx > 0 && <Separator className="my-0" />}
                    <button
                      type="button"
                      onClick={() => handleClick(n)}
                      className={cn(
                        'flex w-full items-start gap-3 px-4 py-2.5 text-left transition-colors hover:bg-muted/60',
                        !isRead && (n.severity === 'error' || n.severity === 'warning') && 'bg-rose-500/[0.04]'
                      )}
                    >
                      <div className={cn('relative mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ring-1', sev.bg, sev.color, sev.ring)}>
                        <SevIcon className="h-4 w-4" />
                        {n.type !== 'system' && n.type !== 'alert' && (
                          <span className="absolute -bottom-1 -right-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-background">
                            <TypeIcon className="h-2.5 w-2.5 text-muted-foreground" />
                          </span>
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <div className="text-xs font-medium leading-snug line-clamp-2 pr-5">{n.title}</div>
                          {!isRead && (n.severity === 'error' || n.severity === 'warning') && (
                            <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-rose-500" />
                          )}
                        </div>
                        {n.desc && (
                          <div className="mt-0.5 text-[11px] text-muted-foreground truncate pr-4">{n.desc}</div>
                        )}
                        <div className="mt-1 flex items-center gap-2">
                          <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
                            <Clock className="h-2.5 w-2.5" />
                            {formatRelativeTime(n.time)}
                          </span>
                          {n.agentName && (
                            <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
                              <Bot className="h-2.5 w-2.5" />
                              {n.agentName}
                            </span>
                          )}
                          {n.actionView === 'plans' && (
                            <span className="ml-auto flex items-center gap-0.5 rounded-full bg-violet-500/10 px-1.5 py-0.5 text-[9px] font-medium text-violet-600 dark:text-violet-300">
                              查看套餐
                              <ArrowUpRight className="h-2.5 w-2.5" />
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                    {/* 删除按钮 */}
                    <button
                      type="button"
                      onClick={(e) => handleDismiss(e, n.id)}
                      className="absolute right-2 top-2 flex h-5 w-5 items-center justify-center rounded-md text-muted-foreground opacity-0 transition-all hover:bg-rose-500/10 hover:text-rose-500 group-hover/item:opacity-100"
                      title="删除此通知"
                      aria-label="删除此通知"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                )
              })}
            </div>
          )}
        </ScrollArea>

        {data && data.notifications.length > 0 && (
          <div className="border-t border-border p-2">
            <Button
              variant="ghost"
              size="sm"
              className="w-full justify-center text-xs text-muted-foreground"
              onClick={() => { setOpen(false); setView('analytics') }}
            >
              <BarChart3 className="h-3 w-3" />
              查看运行分析
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
