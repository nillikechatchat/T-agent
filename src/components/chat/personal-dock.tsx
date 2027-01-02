'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Skeleton } from '@/components/ui/skeleton'
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  Clock3,
  Inbox,
  ListTodo,
  Loader2,
  RefreshCw,
  Sparkles,
  Target,
  X,
} from 'lucide-react'

interface BriefItem {
  id: string
  kind: 'task' | 'reminder' | 'approval' | 'task_loop' | 'goal' | 'inbox'
  title: string
  detail: string
  priority: 'urgent' | 'high' | 'medium' | 'low'
  dueAt: string | null
  overdue: boolean
}

interface PersonalBrief {
  generatedAt: string
  attention: BriefItem[]
  counts: {
    overdueTasks: number
    openTasks: number
    upcomingReminders: number
    pendingApprovals: number
    activeTaskLoops: number
    activeGoals: number
    inboxItems: number
    urgentInbox: number
  }
  nextActions: string[]
}

interface PersonalGoal {
  id: string
  title: string
  description: string
  status: 'active' | 'waiting_user' | 'paused' | 'completed' | 'cancelled'
  priority: 'low' | 'medium' | 'high' | 'urgent'
  progress: number
  lastSummary: string
  steps: Array<{
    id: string
    title: string
    status: 'pending' | 'running' | 'completed' | 'failed'
  }>
}

interface InboxItem {
  id: string
  source: string
  title: string
  summary: string
  priority: 'low' | 'medium' | 'high' | 'urgent'
  occurredAt: string | null
}

interface PersonalAction {
  id: string
  key: string
  kind: string
  title: string
  detail: string
  priority: 'urgent' | 'high' | 'medium' | 'low'
}

type DockTab = 'today' | 'goals' | 'inbox'

const PRIORITY_DOT: Record<string, string> = {
  urgent: 'bg-rose-500',
  high: 'bg-amber-500',
  medium: 'bg-blue-500',
  low: 'bg-slate-400',
}

const GOAL_STATUS: Record<PersonalGoal['status'], { label: string; className: string }> = {
  active: { label: '推进中', className: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' },
  waiting_user: { label: '待确认', className: 'bg-amber-500/10 text-amber-600 dark:text-amber-400' },
  paused: { label: '已暂停', className: 'bg-muted text-muted-foreground' },
  completed: { label: '已完成', className: 'bg-blue-500/10 text-blue-600 dark:text-blue-400' },
  cancelled: { label: '已取消', className: 'bg-rose-500/10 text-rose-600 dark:text-rose-400' },
}

const KIND_ICON = {
  task: CheckCircle2,
  reminder: Clock3,
  approval: AlertTriangle,
  task_loop: RefreshCw,
  goal: Target,
  inbox: Inbox,
} as const

export interface PersonalDockProps {
  agentId: string
  agentName: string
  width?: number
  resizeHandle?: React.ReactNode
  onClose: () => void
  onOpenWorkspace: () => void
  onAsk: (prompt: string) => void
}

export function PersonalDock({
  agentId,
  agentName,
  width,
  resizeHandle,
  onClose,
  onOpenWorkspace,
  onAsk,
}: PersonalDockProps) {
  const [tab, setTab] = useState<DockTab>('today')
  const [brief, setBrief] = useState<PersonalBrief | null>(null)
  const [goals, setGoals] = useState<PersonalGoal[]>([])
  const [inbox, setInbox] = useState<InboxItem[]>([])
  const [actions, setActions] = useState<PersonalAction[]>([])
  const [snoozedActions, setSnoozedActions] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [briefResult, goalsResult, inboxResult, actionsResult] = await Promise.all([
        api<PersonalBrief>(`/api/agents/${agentId}/personal/brief?windowHours=24`).catch(() => null),
        api<{ goals: PersonalGoal[] }>(
          `/api/agents/${agentId}/personal/goals?includeCompleted=false`
        ).catch(() => null),
        api<{ items: InboxItem[] }>(`/api/agents/${agentId}/personal/inbox?limit=30`).catch(() => null),
        api<{ actions: PersonalAction[]; snoozed?: number }>(
          `/api/agents/${agentId}/personal/actions`
        ).catch(() => null),
      ])
      if (!briefResult && !goalsResult && !inboxResult && !actionsResult) {
        throw new Error('Personal Agent 数据加载失败')
      }
      if (briefResult) setBrief(briefResult)
      if (goalsResult) setGoals(goalsResult.goals ?? [])
      if (inboxResult) setInbox(inboxResult.items ?? [])
      if (actionsResult) {
        setActions(actionsResult.actions ?? [])
        setSnoozedActions(actionsResult.snoozed ?? 0)
      }
    } catch (loadError) {
      setError((loadError as Error).message)
    } finally {
      setLoading(false)
    }
  }, [agentId])

  useEffect(() => {
    void load()
  }, [load])

  const counts = brief?.counts
  const attention = brief?.attention ?? []
  const urgentCount = useMemo(
    () => inbox.filter((item) => item.priority === 'urgent' || item.priority === 'high').length,
    [inbox]
  )

  const executeAction = async (action: PersonalAction) => {
    setBusy(`action:${action.id}`)
    try {
      await api(`/api/agents/${agentId}/personal/actions/execute`, {
        method: 'POST',
        body: JSON.stringify({ actionId: action.id }),
      })
      toast.success(`已执行：${action.title}`)
      await load()
    } catch (executeError) {
      toast.error('执行失败', { description: (executeError as Error).message })
    } finally {
      setBusy('')
    }
  }

  const advanceGoal = async (goal: PersonalGoal) => {
    setBusy(`goal:${goal.id}`)
    try {
      await api(`/api/agents/${agentId}/personal/goals/${goal.id}/advance`, {
        method: 'POST',
      })
      toast.success('已推进下一步')
      await load()
    } catch (advanceError) {
      toast.error('推进失败', { description: (advanceError as Error).message })
    } finally {
      setBusy('')
    }
  }

  const snoozeAction = async (action: PersonalAction) => {
    setBusy(`snooze:${action.id}`)
    try {
      await api(`/api/agents/${agentId}/personal/actions/snooze`, {
        method: 'POST',
        body: JSON.stringify({ key: action.key, hours: 24 }),
      })
      toast.success(`已延后 24 小时：${action.title}`)
      await load()
    } catch (snoozeError) {
      toast.error('延后失败', { description: (snoozeError as Error).message })
    } finally {
      setBusy('')
    }
  }

  return (
    <aside
      style={width ? { width } : undefined}
      className="relative flex h-full w-[336px] max-w-[92vw] shrink-0 flex-col border-l border-border/60 bg-background/95 shadow-2xl xl:shadow-none"
    >
      {resizeHandle && (
        <div className="absolute inset-y-0 -left-1.5 z-20 hidden xl:block">{resizeHandle}</div>
      )}
      <div className="relative overflow-hidden border-b border-border/60 px-4 pb-4 pt-4">
        <div className="absolute -right-8 -top-10 h-28 w-28 rounded-full bg-cyan-500/15 blur-2xl" />
        <div className="relative flex items-start gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-cyan-500 to-blue-600 text-white shadow-lg shadow-cyan-500/20">
            <Sparkles className="h-4.5 w-4.5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <h3 className="truncate text-sm font-semibold">Personal Agent</h3>
              <span className="rounded-full bg-emerald-500/10 px-1.5 py-0.5 text-[9px] font-medium text-emerald-600 dark:text-emerald-400">
                在线
              </span>
            </div>
            <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
              {agentName} 的今日工作台
            </p>
          </div>
          <div className="flex shrink-0 items-center">
            <Button
              size="icon"
              variant="ghost"
              onClick={() => void load()}
              disabled={loading}
              className="h-7 w-7"
              aria-label="刷新 Personal Agent 数据"
            >
              <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              onClick={onClose}
              className="h-7 w-7"
              aria-label="关闭 Personal 助手坞"
            >
              <X className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>

        <div className="relative mt-3 grid grid-cols-4 gap-1.5">
          <DockStat label="关注" value={attention.length} />
          <DockStat label="目标" value={counts?.activeGoals ?? goals.length} />
          <DockStat label="收件" value={counts?.inboxItems ?? inbox.length} />
          <DockStat label="审批" value={counts?.pendingApprovals ?? 0} tone="amber" />
        </div>
      </div>

      <div className="flex items-center gap-1 border-b border-border/60 px-3 py-2">
        {([
          ['today', '今日', attention.length],
          ['goals', '目标', goals.length],
          ['inbox', '收件箱', urgentCount],
        ] as const).map(([key, label, count]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={cn(
              'flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] font-medium transition-colors',
              tab === key
                ? 'bg-foreground text-background'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground'
            )}
          >
            {label}
            <span
              className={cn(
                'rounded-full px-1 text-[9px] tabular-nums',
                tab === key ? 'bg-background/20' : 'bg-muted'
              )}
            >
              {count}
            </span>
          </button>
        ))}
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <div className="space-y-2 p-3">
          {loading ? (
            <>
              <Skeleton className="h-20 rounded-2xl" />
              <Skeleton className="h-16 rounded-2xl" />
              <Skeleton className="h-16 rounded-2xl" />
            </>
          ) : error ? (
            <div className="rounded-2xl border border-rose-500/20 bg-rose-500/5 p-4 text-center">
              <AlertTriangle className="mx-auto h-5 w-5 text-rose-500" />
              <p className="mt-2 text-xs font-medium">加载失败</p>
              <p className="mt-1 text-[10px] text-muted-foreground">{error}</p>
              <Button size="sm" variant="outline" onClick={() => void load()} className="mt-3 h-7 text-[11px]">
                重试
              </Button>
            </div>
          ) : tab === 'today' ? (
            <>
              {actions.slice(0, 2).map((action) => (
                <div
                  key={action.id}
                  className="rounded-2xl border border-cyan-500/20 bg-gradient-to-br from-cyan-500/8 to-transparent p-3"
                >
                  <div className="flex items-start gap-2">
                    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-cyan-500/15 text-cyan-600 dark:text-cyan-400">
                      <Sparkles className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold">{action.title}</p>
                      {action.detail && (
                        <p className="mt-1 line-clamp-2 text-[10px] leading-relaxed text-muted-foreground">
                          {action.detail}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="mt-2 flex justify-end gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 text-[10px]"
                      onClick={() => void snoozeAction(action)}
                      disabled={busy === `snooze:${action.id}`}
                    >
                      {busy === `snooze:${action.id}` ? (
                        <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                      ) : (
                        <Clock3 className="mr-1 h-3 w-3" />
                      )}
                      延后
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 text-[10px]"
                      onClick={() => onAsk(`请帮我处理这件事：${action.title}。${action.detail}`)}
                    >
                      让助理处理
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => void executeAction(action)}
                      disabled={busy === `action:${action.id}`}
                      className="h-7 bg-cyan-600 text-[10px] text-white hover:bg-cyan-700"
                    >
                      {busy === `action:${action.id}` ? (
                        <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                      ) : (
                        <ArrowRight className="mr-1 h-3 w-3" />
                      )}
                      执行
                    </Button>
                  </div>
                </div>
              ))}

              {snoozedActions > 0 && (
                <p className="px-1 text-[10px] text-muted-foreground">
                  另有 {snoozedActions} 条建议已延后，可在完整工作台中查看。
                </p>
              )}

              {attention.length === 0 ? (
                <DockEmpty
                  icon={<CheckCircle2 className="h-5 w-5" />}
                  title="今天没有紧急事项"
                  description="可以让助理开始推进长期目标"
                  onAsk={() => onAsk('今天没有紧急事项，请检查长期目标并直接推进最有价值的一步。')}
                />
              ) : (
                attention.slice(0, 6).map((item) => {
                  const Icon = KIND_ICON[item.kind] ?? ListTodo
                  return (
                    <button
                      key={`${item.kind}:${item.id}`}
                      type="button"
                      onClick={() =>
                        onAsk(
                          `请帮我处理「${item.title}」。${item.detail ? `背景：${item.detail}` : ''}`
                        )
                      }
                      className="group flex w-full items-start gap-2.5 rounded-xl border border-transparent p-2.5 text-left transition-colors hover:border-border hover:bg-muted/40"
                    >
                      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                        <Icon className="h-3.5 w-3.5" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-medium">{item.title}</span>
                          <span
                            className={cn(
                              'h-1.5 w-1.5 shrink-0 rounded-full',
                              PRIORITY_DOT[item.priority]
                            )}
                          />
                          {item.overdue && (
                            <span className="shrink-0 rounded bg-rose-500/10 px-1 text-[9px] text-rose-500">
                              逾期
                            </span>
                          )}
                        </span>
                        {item.detail && (
                          <span className="mt-1 block line-clamp-2 text-[10px] leading-relaxed text-muted-foreground">
                            {item.detail}
                          </span>
                        )}
                      </span>
                      <ChevronRight className="mt-1 h-3.5 w-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                    </button>
                  )
                })
              )}
            </>
          ) : tab === 'goals' ? (
            goals.length === 0 ? (
              <DockEmpty
                icon={<Target className="h-5 w-5" />}
                title="还没有长期目标"
                description="让 Personal Agent 帮你拆解目标"
                onAsk={() => onAsk('请帮我梳理当前最重要的长期目标，并拆解成可验证的步骤。')}
              />
            ) : (
              goals.slice(0, 8).map((goal) => {
                const status = GOAL_STATUS[goal.status]
                const nextStep = goal.steps.find((step) => step.status !== 'completed')
                return (
                  <div key={goal.id} className="rounded-2xl border border-border/70 bg-card/60 p-3">
                    <div className="flex items-start gap-2">
                      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-cyan-500/10 text-cyan-600 dark:text-cyan-400">
                        <Target className="h-3.5 w-3.5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <p className="truncate text-xs font-semibold">{goal.title}</p>
                          <span className={cn('shrink-0 rounded px-1 text-[9px]', status.className)}>
                            {status.label}
                          </span>
                        </div>
                        <p className="mt-1 line-clamp-1 text-[10px] text-muted-foreground">
                          {nextStep?.title || goal.lastSummary || goal.description || '等待下一步'}
                        </p>
                      </div>
                      <span className="shrink-0 text-[10px] font-semibold tabular-nums text-muted-foreground">
                        {goal.progress}%
                      </span>
                    </div>
                    <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-blue-600 transition-all"
                        style={{ width: `${Math.max(0, Math.min(100, goal.progress))}%` }}
                      />
                    </div>
                    <div className="mt-2 flex justify-end">
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={goal.status !== 'active' || busy === `goal:${goal.id}`}
                        onClick={() => void advanceGoal(goal)}
                        className="h-7 text-[10px]"
                      >
                        {busy === `goal:${goal.id}` ? (
                          <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                        ) : (
                          <ArrowRight className="mr-1 h-3 w-3" />
                        )}
                        推进下一步
                      </Button>
                    </div>
                  </div>
                )
              })
            )
          ) : inbox.length === 0 ? (
            <DockEmpty
              icon={<Inbox className="h-5 w-5" />}
              title="收件箱已清空"
              description="新的邮件、IM 和日历事件会汇总到这里"
              onAsk={() => onAsk('请检查最近是否有需要处理的收件箱更新。')}
            />
          ) : (
            inbox.slice(0, 10).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() =>
                  onAsk(`请处理这条收件箱内容：「${item.title}」。${item.summary || ''}`)
                }
                className="group flex w-full items-start gap-2.5 rounded-xl border border-transparent p-2.5 text-left transition-colors hover:border-border hover:bg-muted/40"
              >
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-orange-500/10 text-orange-600 dark:text-orange-400">
                  <Inbox className="h-3.5 w-3.5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-xs font-medium">{item.title}</span>
                    <span
                      className={cn('h-1.5 w-1.5 shrink-0 rounded-full', PRIORITY_DOT[item.priority])}
                    />
                  </span>
                  <span className="mt-1 block line-clamp-2 text-[10px] leading-relaxed text-muted-foreground">
                    {item.summary || item.source}
                  </span>
                </span>
                <ChevronRight className="mt-1 h-3.5 w-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
              </button>
            ))
          )}
        </div>
      </ScrollArea>

      <div className="border-t border-border/60 p-3">
        <Button
          variant="outline"
          onClick={onOpenWorkspace}
          className="h-8 w-full rounded-xl text-xs"
        >
          打开完整 Personal 工作台
          <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
        </Button>
      </div>
    </aside>
  )
}

function DockStat({ label, value, tone }: { label: string; value: number; tone?: 'amber' }) {
  return (
    <div className="rounded-xl border border-border/60 bg-background/70 px-1.5 py-2 text-center">
      <div
        className={cn(
          'text-base font-semibold tabular-nums',
          tone === 'amber' && value > 0 && 'text-amber-600 dark:text-amber-400'
        )}
      >
        {value}
      </div>
      <div className="mt-0.5 text-[9px] text-muted-foreground">{label}</div>
    </div>
  )
}

function DockEmpty({
  icon,
  title,
  description,
  onAsk,
}: {
  icon: React.ReactNode
  title: string
  description: string
  onAsk: () => void
}) {
  return (
    <div className="rounded-2xl border border-dashed border-border/80 p-5 text-center">
      <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
        {icon}
      </div>
      <p className="mt-2 text-xs font-medium">{title}</p>
      <p className="mt-1 text-[10px] text-muted-foreground">{description}</p>
      <Button size="sm" variant="outline" onClick={onAsk} className="mt-3 h-7 rounded-lg text-[10px]">
        让助理开始
      </Button>
    </div>
  )
}
