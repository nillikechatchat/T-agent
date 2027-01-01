'use client'

import { useEffect, useMemo, useState } from 'react'
import { api } from '@/lib/api'
import { useAppStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { ActivationCard } from '@/components/app/activation-card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bot,
  BrainCircuit,
  CheckCircle2,
  Compass,
  Gauge,
  LineChart,
  MessageSquarePlus,
  Radar,
  ShieldCheck,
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
  {
    icon: MessageSquarePlus,
    label: '新对话',
    description: '开始或继续任务',
    view: 'chat' as const,
    gradient: 'from-emerald-500 via-teal-500 to-cyan-600',
    ring: 'ring-emerald-500/20',
  },
  {
    icon: Sparkles,
    label: '技能',
    description: '扩展智能体能力',
    view: 'skills' as const,
    gradient: 'from-cyan-500 via-blue-500 to-indigo-600',
    ring: 'ring-cyan-500/20',
  },
  {
    icon: Workflow,
    label: '工作流',
    description: '编排自动化执行',
    view: 'workflows' as const,
    gradient: 'from-violet-500 via-purple-500 to-fuchsia-600',
    ring: 'ring-violet-500/20',
  },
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
    {
      label: '智能体',
      value: ov.totalAgents,
      hint: `${ov.activeAgents} 活跃`,
      icon: Bot,
      accentIcon: BrainCircuit,
      gradient: 'from-emerald-500 via-teal-500 to-cyan-600',
      glow: 'bg-emerald-500/12',
      ring: 'ring-emerald-500/20',
    },
    {
      label: '运行',
      value: ov.totalRuns,
      hint: `${ov.totalConversations} 会话`,
      icon: Activity,
      accentIcon: Radar,
      gradient: 'from-sky-500 via-blue-500 to-indigo-600',
      glow: 'bg-sky-500/12',
      ring: 'ring-sky-500/20',
    },
    {
      label: '成功率',
      value: `${ov.successRate.toFixed(1)}%`,
      hint: ov.successRate >= 90 ? '健康' : '需关注',
      icon: ShieldCheck,
      accentIcon: CheckCircle2,
      gradient: 'from-violet-500 via-purple-500 to-fuchsia-600',
      glow: 'bg-violet-500/12',
      ring: 'ring-violet-500/20',
      warning: ov.successRate < 90,
    },
    {
      label: 'Token',
      value: ov.totalTokens >= 1000 ? `${(ov.totalTokens / 1000).toFixed(1)}K` : ov.totalTokens,
      hint: `${ov.completedTasks} 任务完成`,
      icon: Gauge,
      accentIcon: Zap,
      gradient: 'from-amber-500 via-orange-500 to-rose-500',
      glow: 'bg-amber-500/12',
      ring: 'ring-amber-500/20',
    },
  ]

  return (
    <div className="space-y-4">
      <ActivationCard />
      <section className="relative overflow-hidden rounded-2xl border border-border bg-card/60 p-5">
        <div className="pointer-events-none absolute -right-16 -top-24 h-64 w-64 rounded-full bg-emerald-500/12 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-1/3 h-48 w-48 rounded-full bg-cyan-500/8 blur-3xl" />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-4">
            <div className="relative hidden h-16 w-16 shrink-0 items-center justify-center rounded-[22px] bg-gradient-to-br from-emerald-500 via-teal-500 to-cyan-600 text-white shadow-xl shadow-emerald-500/25 sm:flex">
              <div className="absolute inset-1 rounded-[18px] border border-white/20" />
              <Compass className="h-8 w-8" />
              <span className="absolute -right-1 -top-1 flex h-6 w-6 items-center justify-center rounded-full bg-background text-emerald-500 shadow-sm ring-1 ring-emerald-500/20">
                <Sparkles className="h-3 w-3" />
              </span>
            </div>
            <div className="min-w-0">
              <Badge variant="outline" className="h-6 rounded-full bg-emerald-500/10 px-2 text-[10px] text-emerald-600 dark:text-emerald-400">
                <span className="mr-1.5 h-1.5 w-1.5 rounded-full bg-emerald-500" />
                运行正常
              </Badge>
              <h1 className="mt-2.5 text-2xl font-semibold tracking-tight">今天要推进什么？</h1>
              <p className="mt-1 max-w-xl text-sm text-muted-foreground">
                保持注意力在目标、对话和执行结果上，系统状态自动收敛到下方指标。
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              className="h-10 rounded-xl bg-emerald-600 px-4 text-white shadow-sm hover:bg-emerald-700"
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
                  className="h-10 gap-2 rounded-xl border-border/80 bg-background/70 px-3"
                  onClick={() => setView(action.view)}
                  title={action.description}
                >
                  <span className={cn('flex h-7 w-7 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-sm ring-2', action.gradient, action.ring)}>
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                  <span>{action.label}</span>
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
              className="group relative overflow-hidden rounded-2xl border border-border bg-card/60 p-4 text-left transition-all hover:-translate-y-0.5 hover:border-emerald-500/25 hover:shadow-md"
            >
              <span className={cn('pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full blur-2xl', metric.glow)} />
              <span className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/50 to-transparent dark:via-white/10" />
              <div className="relative flex items-start gap-3">
                <span className={cn('relative flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br text-white shadow-md ring-2', metric.gradient, metric.ring)}>
                  <Icon className="h-5 w-5" />
                  <span className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-background text-muted-foreground shadow-sm ring-1 ring-border">
                    <metric.accentIcon className="h-2.5 w-2.5" />
                  </span>
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-muted-foreground">{metric.label}</span>
                    {metric.warning && <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />}
                  </div>
                  <div className="mt-1.5 text-2xl font-semibold leading-none tabular-nums">{metric.value}</div>
                  <div className="mt-1.5 text-[11px] text-muted-foreground">{metric.hint}</div>
                </div>
              </div>
            </button>
          )
        })}
      </section>

      <section className="rounded-2xl border border-border bg-card/60 p-4">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 via-teal-500 to-cyan-600 text-white shadow-sm ring-2 ring-emerald-500/20">
              <LineChart className="h-4.5 w-4.5" />
            </span>
            <div>
              <h2 className="text-sm font-semibold">执行趋势</h2>
              <p className="text-[11px] text-muted-foreground">近 14 天运行与 Token 消耗</p>
            </div>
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
