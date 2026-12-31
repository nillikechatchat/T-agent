'use client'

import { useEffect, useMemo, useState } from 'react'
import { api } from '@/lib/api'
import { useAppStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bot,
  CheckCircle2,
  MessageSquarePlus,
  Sparkles,
  Workflow,
  Zap,
} from 'lucide-react'
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip as RTooltip,
  XAxis,
  YAxis,
} from 'recharts'

interface Overview {
  totalAgents: number
  activeAgents: number
  totalRuns: number
  totalTokens: number
  successRate: number
  totalConversations: number
  completedTasks: number
}

interface RunsPerDay {
  date: string
  runs: number
  tokens: number
}

interface AnalyticsData {
  overview: Overview
  runsPerDay: RunsPerDay[]
}

interface Agent {
  id: string
  name: string
  type: string
  status: string
}

const QUICK_ACTIONS = [
  { icon: MessageSquarePlus, label: '新对话', view: 'chat' as const },
  { icon: Sparkles, label: '技能', view: 'skills' as const },
  { icon: Workflow, label: '工作流', view: 'workflows' as const },
]

export function DashboardView() {
  const { setView, setSelectedAgentId } = useAppStore()
  const [data, setData] = useState<AnalyticsData | null>(null)
  const [agents, setAgents] = useState<Agent[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    Promise.all([
      api<AnalyticsData>('/api/analytics'),
      api<{ agents: Agent[] }>('/api/agents'),
    ])
      .then(([analytics, agentResult]) => {
        setData(analytics)
        setAgents(agentResult.agents)
      })
      .finally(() => setLoading(false))
  }, [])

  const activeAgent = useMemo(
    () => agents.find((agent) => agent.status === 'active') ?? agents[0],
    [agents]
  )

  if (loading || !data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-[136px] rounded-2xl" />
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-[104px] rounded-2xl" />
          ))}
        </div>
        <Skeleton className="h-[280px] rounded-2xl" />
      </div>
    )
  }

  const ov = data.overview
  const metrics = [
    { label: '智能体', value: ov.totalAgents, hint: `${ov.activeAgents} 活跃`, icon: Bot },
    { label: '运行', value: ov.totalRuns, hint: `${ov.totalConversations} 会话`, icon: Activity },
    {
      label: '成功率',
      value: `${ov.successRate.toFixed(1)}%`,
      hint: ov.successRate >= 90 ? '健康' : '需关注',
      icon: CheckCircle2,
      warning: ov.successRate < 90,
    },
    {
      label: 'Token',
      value: ov.totalTokens >= 1000 ? `${(ov.totalTokens / 1000).toFixed(1)}K` : ov.totalTokens,
      hint: `${ov.completedTasks} 任务完成`,
      icon: Zap,
    },
  ]

  return (
    <div className="space-y-4">
      <section className="relative overflow-hidden rounded-2xl border border-border bg-card/60 p-5">
        <div className="pointer-events-none absolute -right-16 -top-24 h-64 w-64 rounded-full bg-emerald-500/10 blur-3xl" />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <Badge variant="outline" className="h-6 rounded-full bg-emerald-500/10 px-2 text-[10px] text-emerald-600 dark:text-emerald-400">
              <span className="mr-1.5 h-1.5 w-1.5 rounded-full bg-emerald-500" />
              运行正常
            </Badge>
            <h1 className="mt-3 text-2xl font-semibold tracking-tight">今天要推进什么？</h1>
            <p className="mt-1 max-w-xl text-sm text-muted-foreground">
              保持注意力在目标、对话和执行结果上，系统状态自动收敛到下方指标。
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              className="h-9 rounded-xl bg-emerald-600 text-white hover:bg-emerald-700"
              onClick={() => {
                if (activeAgent) setSelectedAgentId(activeAgent.id)
                setView('chat')
              }}
            >
              继续对话
              <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
            </Button>
            {QUICK_ACTIONS.map((action) => {
              const Icon = action.icon
              return (
                <Button
                  key={action.label}
                  size="sm"
                  variant="outline"
                  className="h-9 rounded-xl"
                  onClick={() => setView(action.view)}
                >
                  <Icon className="mr-1.5 h-3.5 w-3.5" />
                  {action.label}
                </Button>
              )
            })}
          </div>
        </div>
      </section>

      <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {metrics.map((metric) => {
          const Icon = metric.icon
          return (
            <button
              key={metric.label}
              type="button"
              onClick={() => setView(metric.label === '智能体' ? 'agents' : 'analytics')}
              className="group rounded-2xl border border-border bg-card/60 p-4 text-left transition-colors hover:border-emerald-500/30 hover:bg-accent/40"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">{metric.label}</span>
                <Icon className={cn('h-4 w-4', metric.warning ? 'text-amber-500' : 'text-muted-foreground')} />
              </div>
              <div className="mt-3 flex items-baseline gap-2">
                <span className="text-2xl font-semibold tabular-nums">{metric.value}</span>
                {metric.warning && <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />}
              </div>
              <div className="mt-1 text-[11px] text-muted-foreground">{metric.hint}</div>
            </button>
          )
        })}
      </section>

      <section className="rounded-2xl border border-border bg-card/60 p-4">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold">执行趋势</h2>
            <p className="text-[11px] text-muted-foreground">近 14 天运行与 Token 消耗</p>
          </div>
          <Button variant="ghost" size="sm" className="h-8 rounded-xl" onClick={() => setView('analytics')}>
            详情
            <ArrowRight className="ml-1 h-3.5 w-3.5" />
          </Button>
        </div>
        <ResponsiveContainer width="100%" height={224}>
          <AreaChart data={data.runsPerDay} margin={{ top: 8, right: 12, bottom: 0, left: -18 }}>
            <defs>
              <linearGradient id="dashboardRuns" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="var(--chart-1)" stopOpacity={0.35} />
                <stop offset="95%" stopColor="var(--chart-1)" stopOpacity={0} />
              </linearGradient>
              <linearGradient id="dashboardTokens" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="var(--chart-2)" stopOpacity={0.22} />
                <stop offset="95%" stopColor="var(--chart-2)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" className="stroke-muted" vertical={false} />
            <XAxis dataKey="date" tick={{ fontSize: 10 }} tickLine={false} axisLine={false} />
            <YAxis tick={{ fontSize: 10 }} tickLine={false} axisLine={false} />
            <RTooltip
              contentStyle={{
                background: 'var(--card)',
                border: '1px solid var(--border)',
                borderRadius: 10,
                fontSize: 11,
              }}
            />
            <Area type="monotone" dataKey="runs" stroke="var(--chart-1)" strokeWidth={2} fill="url(#dashboardRuns)" name="运行" />
            <Area type="monotone" dataKey="tokens" stroke="var(--chart-2)" strokeWidth={2} fill="url(#dashboardTokens)" name="Token" />
          </AreaChart>
        </ResponsiveContainer>
      </section>
    </div>
  )
}
