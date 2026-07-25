'use client'

import { useEffect, useState, useCallback } from 'react'
import { api } from '@/lib/api'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { useAppStore } from '@/lib/store'
import { getAgentTypeInfo, AGENT_TYPES } from '@/lib/agents'
import { cn } from '@/lib/utils'
import { PLATFORM_VERSION, VERSION_HIGHLIGHTS } from '@/lib/version'
import {
  Bot,
  Activity,
  CheckCircle2,
  Zap,
  TrendingUp,
  ArrowRight,
  Sparkles,
  LayoutTemplate,
  Workflow,
  MessageSquare,
  BookOpen,
  Server,
  XCircle,
  Settings as SettingsIcon,
  AlertTriangle,
} from 'lucide-react'
import {
  Area,
  AreaChart,
  ResponsiveContainer,
  Tooltip as RTooltip,
  XAxis,
  YAxis,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
} from 'recharts'

interface Overview {
  totalAgents: number
  activeAgents: number
  totalRuns: number
  totalTokens: number
  successRate: number
  avgDuration: number
  totalConversations: number
  pendingTasks: number
  inProgressTasks: number
  completedTasks: number
}
interface RunsPerDay {
  date: string
  runs: number
  success: number
  failed: number
  tokens: number
}
interface RunsPerAgent {
  name: string
  type: string
  runs: number
  tokens: number
  successRate: number
}
interface AnalyticsData {
  overview: Overview
  runsPerDay: RunsPerDay[]
  runsPerAgent: RunsPerAgent[]
}
interface Agent {
  id: string
  name: string
  description: string
  type: string
  status: string
  successRate: number
  totalRuns: number
  capabilities: string
  tags: string
  createdAt: string
}

// Matrix bridge 状态（精简版，仅用于 Dashboard 指示器）
interface MatrixStatusBrief {
  ok: boolean
  bridgeOnline: boolean
  bridgeStatus: { connected: boolean; userId: string; homeserver: string } | null
  homeserverConfigured: boolean
  accessTokenConfigured: boolean
}

const PIE_COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)', 'var(--chart-1)']

export function DashboardView() {
  const { setView, setSelectedAgentId } = useAppStore()
  const [data, setData] = useState<AnalyticsData | null>(null)
  const [agents, setAgents] = useState<Agent[]>([])
  const [matrixStatus, setMatrixStatus] = useState<MatrixStatusBrief | null>(null)
  const [loading, setLoading] = useState(true)
  const [layoutPrefs, setLayoutPrefs] = useState<Record<string, boolean>>({
    stats: true,
    charts: true,
    agents: true,
    tasks: true,
  })

  // 加载布局偏好
  useEffect(() => {
    api<{ value: string }>('/api/settings/pref?key=dashboard.layout')
      .then((data) => {
        if (data.value) {
          try { setLayoutPrefs(JSON.parse(data.value)) } catch {}
        }
      })
      .catch(() => {})
  }, [])

  // 保存布局偏好
  const saveLayoutPref = useCallback((key: string, visible: boolean) => {
    const next = { ...layoutPrefs, [key]: visible }
    setLayoutPrefs(next)
    fetch('/api/settings/pref', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: 'dashboard.layout', value: JSON.stringify(next) }),
    }).catch(() => {})
  }, [layoutPrefs])

  useEffect(() => {
    Promise.all([
      api<AnalyticsData>('/api/analytics'),
      api<{ agents: Agent[] }>('/api/agents'),
      // Matrix 状态失败不阻断 Dashboard 加载
      api<MatrixStatusBrief>('/api/matrix/status').catch(() => null),
    ])
      .then(([a, b, m]) => {
        setData(a)
        setAgents(b.agents)
        setMatrixStatus(m)
      })
      .finally(() => setLoading(false))
  }, [])

  if (loading || !data) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="h-32 rounded-xl bg-muted/40 shimmer" />
        ))}
      </div>
    )
  }

  const ov = data.overview
  const typeDistribution = AGENT_TYPES.map((t, i) => ({
    name: t.label,
    value: agents.filter((a) => a.type === t.type).length,
    color: PIE_COLORS[i],
  })).filter((d) => d.value > 0)

  const errorRate = ov.totalRuns > 0 ? ((ov.totalRuns - ov.totalRuns * ov.successRate / 100) / ov.totalRuns * 100) : 0
  const hasHighErrorRate = errorRate > 10

  const stats = [
    {
      label: '智能体总数',
      value: ov.totalAgents,
      suffix: '',
      icon: Bot,
      gradient: 'from-emerald-500 to-teal-600',
      change: `+${ov.activeAgents} 活跃`,
      sub: '已部署智能体',
      warning: false,
    },
    {
      label: '累计运行次数',
      value: ov.totalRuns,
      suffix: '',
      icon: Activity,
      gradient: 'from-cyan-500 to-blue-500',
      change: `${ov.totalConversations} 会话`,
      sub: '全部历史调用',
      warning: false,
    },
    {
      label: '平均成功率',
      value: ov.successRate,
      suffix: '%',
      icon: CheckCircle2,
      gradient: hasHighErrorRate ? 'from-rose-500 to-red-500' : 'from-violet-500 to-purple-500',
      change: `${ov.avgDuration}ms 均耗时`,
      sub: hasHighErrorRate ? `错误率 ${errorRate.toFixed(1)}%` : '近 14 天',
      warning: hasHighErrorRate,
    },
    {
      label: 'Token 消耗',
      value: ov.totalTokens > 1000 ? (ov.totalTokens / 1000).toFixed(1) : ov.totalTokens,
      suffix: ov.totalTokens > 1000 ? 'K' : '',
      icon: Zap,
      gradient: 'from-amber-500 to-orange-500',
      change: `${ov.completedTasks} 任务完成`,
      sub: '近 14 天累计',
      warning: false,
    },
  ]

  return (
    <div className="space-y-6">
      {/* Hero banner */}
      <div className="relative overflow-hidden rounded-2xl border border-border bg-gradient-to-br from-emerald-500/10 via-teal-500/5 to-transparent p-6">
        <div className="bg-grid absolute inset-0 opacity-40" />
        <div className="relative flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="space-y-2">
            <div className="flex items-center gap-2 flex-wrap">
              <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-0">
                <Sparkles className="h-3 w-3 mr-1" />
                {PLATFORM_VERSION}
              </Badge>
              <Badge variant="outline" className="font-normal">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 mr-1.5 pulse-ring" />
                所有服务运行正常
              </Badge>
              {VERSION_HIGHLIGHTS.map((h) => (
                <Badge
                  key={h.label}
                  className={cn(
                    'border-0 text-[10px]',
                    h.color === 'violet' && 'bg-violet-500/15 text-violet-600 dark:text-violet-400',
                    h.color === 'emerald' && 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
                    h.color === 'teal' && 'bg-teal-500/15 text-teal-600 dark:text-teal-400',
                  )}
                >
                  {h.isNew && '新增 · '}{h.label}
                </Badge>
              ))}
            </div>
            <h2 className="text-2xl font-bold tracking-tight">
              欢迎使用 <span className="text-gradient">T-agent</span>
            </h2>
            <p className="text-sm text-muted-foreground max-w-xl">
              一站式 AI 智能体管理平台。支持多运行时（内置/Hermes/OpenClaw）、记忆+做梦模块、工作流链式编排、Markdown 渲染，并实时追踪 AI 前沿动态与学术论文。
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={() => {
                localStorage.removeItem('onboarding-completed')
                window.location.reload()
              }}
              variant="outline"
              size="sm"
            >
              <Sparkles className="h-3.5 w-3.5 mr-1.5" />
              快速开始
            </Button>
            <Button
              onClick={() => setView('skills')}
              className="bg-gradient-to-br from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white"
            >
              <LayoutTemplate className="h-4 w-4 mr-1.5" />
              浏览模板
            </Button>
            <Button variant="outline" onClick={() => setView('workflows')}>
              <Workflow className="h-4 w-4 mr-1.5" />
              编排工作流
            </Button>
          </div>
        </div>
      </div>

      {/* Quick actions */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          { icon: MessageSquare, label: '智能体对话', desc: '多轮交互', view: 'chat' as const, color: 'text-emerald-500', bg: 'bg-emerald-500/10' },
          { icon: LayoutTemplate, label: '模板市场', desc: '一键部署', view: 'skills' as const, color: 'text-violet-500', bg: 'bg-violet-500/10' },
          { icon: Workflow, label: '工作流编排', desc: '可视化协作', view: 'workflows' as const, color: 'text-teal-500', bg: 'bg-teal-500/10' },
          { icon: BookOpen, label: '论文检索', desc: '前沿研究', view: 'analytics' as const, color: 'text-cyan-500', bg: 'bg-cyan-500/10' },
        ].map((q) => {
          const Icon = q.icon
          return (
            <button
              key={q.label}
              onClick={() => setView(q.view)}
              className="group flex items-center gap-3 rounded-xl border border-border bg-card/50 p-3 text-left transition-all hover:border-emerald-500/40 hover:bg-accent/40 hover:shadow-sm"
            >
              <div className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', q.bg, q.color)}>
                <Icon className="h-4.5 w-4.5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-medium truncate">{q.label}</div>
                <div className="text-[11px] text-muted-foreground truncate">{q.desc}</div>
              </div>
              <ArrowRight className="h-3.5 w-3.5 ml-auto text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity" />
            </button>
          )
        })}
      </div>

      {/* Matrix Bridge 状态指示器（离线时显示启动指引，在线时显示连接状态） */}
      {matrixStatus && (
        <div
          className={cn(
            'flex items-center gap-3 rounded-xl border p-3 transition-colors',
            matrixStatus.bridgeOnline
              ? matrixStatus.bridgeStatus?.connected
                ? 'border-emerald-500/30 bg-emerald-500/[0.04]'
                : 'border-amber-500/30 bg-amber-500/[0.04]'
              : 'border-rose-500/30 bg-rose-500/[0.04]'
          )}
        >
          <div
            className={cn(
              'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg',
              matrixStatus.bridgeOnline
                ? matrixStatus.bridgeStatus?.connected
                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                  : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
            )}
          >
            {matrixStatus.bridgeOnline ? (
              matrixStatus.bridgeStatus?.connected ? (
                <CheckCircle2 className="h-4.5 w-4.5" />
              ) : (
                <Server className="h-4.5 w-4.5" />
              )
            ) : (
              <XCircle className="h-4.5 w-4.5" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-medium">Matrix Bridge</span>
              {matrixStatus.bridgeOnline ? (
                matrixStatus.bridgeStatus?.connected ? (
                  <Badge className="h-5 text-[10px] px-1.5 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-0">
                    已连接
                  </Badge>
                ) : (
                  <Badge className="h-5 text-[10px] px-1.5 bg-amber-500/15 text-amber-600 dark:text-amber-400 border-0">
                    在线 · 未登录
                  </Badge>
                )
              ) : (
                <Badge className="h-5 text-[10px] px-1.5 bg-rose-500/15 text-rose-600 dark:text-rose-400 border-0">
                  离线
                </Badge>
              )}
            </div>
            <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
              {matrixStatus.bridgeOnline
                ? matrixStatus.bridgeStatus?.connected
                  ? `已登录：${matrixStatus.bridgeStatus.userId}`
                  : 'Bridge 已启动，请在设置中登录 Matrix 账号'
                : 'Bridge 服务未启动，运行 docker-compose -f docker-compose.matrix.yml up -d 启动'}
            </p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setView('settings')}
            className="h-8 shrink-0 text-xs text-emerald-600 dark:text-emerald-400"
          >
            <SettingsIcon className="h-3.5 w-3.5 mr-1" />
            前往设置
          </Button>
        </div>
      )}

      {/* Stat cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {stats.map((s) => {
          const Icon = s.icon
          return (
            <Card key={s.label} className="relative overflow-hidden group hover:shadow-lg transition-shadow">
              <div className={cn('absolute -right-6 -top-6 h-24 w-24 rounded-full bg-gradient-to-br opacity-10 blur-2xl group-hover:opacity-20 transition-opacity', s.gradient)} />
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <div className="flex items-center gap-1.5">
                  <CardTitle className="text-xs font-medium text-muted-foreground">{s.label}</CardTitle>
                  {s.warning && (
                    <AlertTriangle className="h-3.5 w-3.5 text-rose-500 animate-pulse" />
                  )}
                </div>
                <div className={cn('flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br text-white shadow-sm', s.gradient)}>
                  <Icon className="h-4 w-4" />
                </div>
              </CardHeader>
              <CardContent className="space-y-1.5">
                <div className="text-2xl font-bold tracking-tight tabular-nums">
                  {s.value}
                  <span className="text-sm text-muted-foreground font-normal">{s.suffix}</span>
                </div>
                <div className="flex items-center gap-1 text-xs">
                  <TrendingUp className="h-3 w-3 text-emerald-500" />
                  <span className="text-emerald-600 dark:text-emerald-400 font-medium">{s.change}</span>
                </div>
                <p className="text-[11px] text-muted-foreground">{s.sub}</p>
              </CardContent>
            </Card>
          )
        })}
      </div>

      {/* Charts row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Runs over time */}
        <Card className="lg:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <div>
              <CardTitle className="text-sm font-semibold">运行趋势</CardTitle>
              <CardDescription className="text-xs">近 14 天智能体调用次数与 Token 消耗</CardDescription>
            </div>
            <Badge variant="outline" className="font-mono text-[10px]">
              <Activity className="h-3 w-3 mr-1" />
              实时
            </Badge>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={240}>
              <AreaChart data={data.runsPerDay} margin={{ top: 4, right: 8, bottom: 0, left: -16 }}>
                <defs>
                  <linearGradient id="gradRuns" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="var(--chart-1)" stopOpacity={0.4} />
                    <stop offset="95%" stopColor="var(--chart-1)" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="gradTokens" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="var(--chart-2)" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="var(--chart-2)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" className="stroke-muted" vertical={false} />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} className="text-muted-foreground" tickLine={false} axisLine={false} />
                <YAxis tick={{ fontSize: 11 }} className="text-muted-foreground" tickLine={false} axisLine={false} />
                <RTooltip
                  contentStyle={{
                    background: 'var(--card)',
                    border: '1px solid var(--border)',
                    borderRadius: 8,
                    fontSize: 12,
                  }}
                />
                <Area type="monotone" dataKey="runs" stroke="var(--chart-1)" strokeWidth={2} fill="url(#gradRuns)" name="运行次数" />
                <Area type="monotone" dataKey="tokens" stroke="var(--chart-2)" strokeWidth={2} fill="url(#gradTokens)" name="Token" />
              </AreaChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        {/* Agent type distribution */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold">智能体类型分布</CardTitle>
            <CardDescription className="text-xs">按类型统计已部署智能体</CardDescription>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={180}>
              <PieChart>
                <Pie data={typeDistribution} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={45} outerRadius={70} paddingAngle={3}>
                  {typeDistribution.map((d) => (
                    <Cell key={d.name} fill={d.color} stroke="none" />
                  ))}
                </Pie>
                <RTooltip
                  contentStyle={{
                    background: 'var(--card)',
                    border: '1px solid var(--border)',
                    borderRadius: 8,
                    fontSize: 12,
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
            <div className="grid grid-cols-2 gap-1.5 mt-2">
              {typeDistribution.map((d) => (
                <div key={d.name} className="flex items-center gap-1.5 text-[11px]">
                  <span className="h-2 w-2 rounded-full" style={{ background: d.color }} />
                  <span className="text-muted-foreground truncate">{d.name}</span>
                  <span className="ml-auto font-medium tabular-nums">{d.value}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Agents list + activity */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
            <div>
              <CardTitle className="text-sm font-semibold">智能体列表</CardTitle>
              <CardDescription className="text-xs">已部署的智能体及其运行状态</CardDescription>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setView('agents')} className="text-emerald-600 dark:text-emerald-400 h-7">
              查看全部
              <ArrowRight className="h-3.5 w-3.5 ml-1" />
            </Button>
          </CardHeader>
          <CardContent className="space-y-2">
            {agents.slice(0, 5).map((a) => {
              const info = getAgentTypeInfo(a.type)
              return (
                <button
                  key={a.id}
                  onClick={() => {
                    setSelectedAgentId(a.id)
                    setView('chat')
                  }}
                  className="group flex w-full items-center gap-3 rounded-lg border border-border bg-card/50 p-3 text-left transition-all hover:border-emerald-500/40 hover:bg-accent/40"
                >
                  <div className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br text-white shadow-sm', info.gradient)}>
                    <Bot className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium truncate">{a.name}</span>
                      <Badge variant="outline" className="h-4 text-[10px] px-1.5 font-normal">{info.label}</Badge>
                      <span className={cn('h-1.5 w-1.5 rounded-full', a.status === 'active' ? 'bg-emerald-500 pulse-ring' : 'bg-amber-500')} />
                    </div>
                    <p className="text-xs text-muted-foreground truncate">{a.description}</p>
                  </div>
                  <div className="flex items-center gap-4 text-right">
                    <div>
                      <div className="text-xs text-muted-foreground">运行</div>
                      <div className="text-sm font-semibold tabular-nums">{a.totalRuns}</div>
                    </div>
                    <div>
                      <div className="text-xs text-muted-foreground">成功率</div>
                      <div className="text-sm font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">{a.successRate.toFixed(1)}%</div>
                    </div>
                    <ArrowRight className="h-4 w-4 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity" />
                  </div>
                </button>
              )
            })}
          </CardContent>
        </Card>

      </div>

      {/* Task progress row */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
          <div>
            <CardTitle className="text-sm font-semibold">任务执行概况</CardTitle>
            <CardDescription className="text-xs">当前任务状态分布</CardDescription>
          </div>
          <Button variant="ghost" size="sm" onClick={() => setView('tasks')} className="text-emerald-600 dark:text-emerald-400 h-7">
            管理任务
            <ArrowRight className="h-3.5 w-3.5 ml-1" />
          </Button>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {[
              { label: '待处理', value: ov.pendingTasks, color: 'text-amber-500', bar: 'bg-amber-500' },
              { label: '进行中', value: ov.inProgressTasks, color: 'text-cyan-500', bar: 'bg-cyan-500' },
              { label: '已完成', value: ov.completedTasks, color: 'text-emerald-500', bar: 'bg-emerald-500' },
            ].map((t) => {
              const total = ov.pendingTasks + ov.inProgressTasks + ov.completedTasks || 1
              const pct = Math.round((t.value / total) * 100)
              return (
                <div key={t.label} className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-muted-foreground">{t.label}</span>
                    <span className={cn('text-sm font-semibold tabular-nums', t.color)}>{t.value}</span>
                  </div>
                  <Progress value={pct} className="h-1.5" />
                  <div className="text-[10px] text-muted-foreground">占比 {pct}%</div>
                </div>
              )
            })}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
