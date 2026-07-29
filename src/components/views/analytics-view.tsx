'use client'

// 数据中心视图：现代化重设计
// 顶部 Hero + KPI 卡片，下方 Tab 切换 FeedView/UsageView
// 风格参考：Vercel Analytics / Linear / Stripe Dashboard

import { useEffect, useState, useCallback, useMemo } from 'react'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { UsageView } from './usage-view'
import {
  BarChart3, MessageSquare, Zap, Activity,
  ArrowUpRight, ArrowDownRight, Bot, Sparkles, RefreshCw, Minus,
  Route,
} from 'lucide-react'

// 概览数据类型（与 /api/analytics 返回结构对齐）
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
interface AnalyticsData {
  overview: Overview
  runsPerDay: RunsPerDay[]
}
interface TokenOptimizationData {
  aggregate: {
    requestCount: number
    inputTokens: number
    outputTokens: number
    savedTokens: number
    savingsRate: number
    fallbackRate: number
    quality: { pass: number; fail: number; pending: number; passRate: number }
  }
}

// 数字格式化：大数转 K/M
function fmtNum(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M'
  if (n >= 1_000) return (n / 1_000).toFixed(1) + 'K'
  return String(n)
}

// 执行链路列表组件
function TraceListView() {
  const [traces, setTraces] = useState<Array<{ traceId: string; agentId: string; input: string; output: string; totalTokens: number; totalCost: number; duration: number; status: string; createdAt: string }>>([])
  const [slo, setSlo] = useState<Array<{ window: string; successRate: number; p95Latency: number; queueBacklog: number }>>([])
  const [selected, setSelected] = useState<{ traceId: string; spans: Array<{ spanId: string; parentSpanId: string; kind: string; status: string; startedAt: string }> } | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    api<{ traces: typeof traces }>('/api/analytics/traces?pageSize=20')
      .then((data) => setTraces(data.traces || []))
      .catch(() => {})
      .finally(() => setLoading(false))
    api<{ windows: typeof slo }>('/api/analytics/slo').then((data) => setSlo(data.windows || [])).catch(() => {})
  }, [])

  if (loading) {
    return <div className="space-y-2">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-16" />)}</div>
  }

  if (traces.length === 0) {
    return (
      <Card>
        <CardContent className="p-8 text-center">
          <Route className="h-8 w-8 mx-auto mb-2 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">暂无执行链路数据</p>
          <p className="text-xs text-muted-foreground mt-1">智能体执行任务后会自动记录链路</p>
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        {slo.map((window) => (
          <Card key={window.window}><CardContent className="p-3 text-xs space-y-1">
            <div className="font-medium">SLO {window.window}</div>
            <div>成功率 {(window.successRate * 100).toFixed(1)}%</div>
            <div>P95 {Math.round(window.p95Latency)}ms · 队列 {window.queueBacklog}</div>
          </CardContent></Card>
        ))}
      </div>
      {traces.map((t) => (
        <Card key={t.traceId} className="hover:border-emerald-500/40 transition-colors cursor-pointer" onClick={() => {
          api<typeof selected>(`/api/analytics/traces?mode=detail&traceId=${encodeURIComponent(t.traceId)}`).then((data) => setSelected(data)).catch(() => {})
        }}>
          <CardContent className="p-3 flex items-center gap-3">
            <div className={cn(
              'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
              t.status === 'completed' ? 'bg-emerald-500/10 text-emerald-500' : 'bg-rose-500/10 text-rose-500'
            )}>
              {t.status === 'completed' ? <Activity className="h-4 w-4" /> : <Minus className="h-4 w-4" />}
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-sm truncate">{t.input || '无输入'}</div>
              <div className="text-[10px] text-muted-foreground truncate">{t.output || '无输出'}</div>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-muted-foreground shrink-0">
              <span className="flex items-center gap-1"><Zap className="h-3 w-3" />{fmtNum(t.totalTokens)}</span>
              <span className="font-mono tabular-nums">{t.duration >= 1000 ? `${(t.duration / 1000).toFixed(1)}s` : `${t.duration}ms`}</span>
            </div>
          </CardContent>
        </Card>
      ))}
      {selected && (
        <Card><CardContent className="p-3 space-y-2">
          <div className="text-sm font-medium">Span 树 · {selected.traceId}</div>
          {selected.spans.map((span) => <div key={span.spanId} className="text-xs border-l pl-2">
            {span.kind} · {span.status}{span.parentSpanId ? ' · 子 Span' : ' · 根 Span'}
          </div>)}
          <p className="text-xs text-muted-foreground">死信导出任务可由管理员通过导出修复接口重新入队。</p>
        </CardContent></Card>
      )}
    </div>
  )
}

// 计算百分比变化（最近一天 vs 前一天）
function calcChange(values: number[]): { change: string; trend: 'up' | 'down' | 'flat' } {
  if (values.length < 2) return { change: '0%', trend: 'flat' }
  const curr = values[values.length - 1]
  const prev = values[values.length - 2]
  if (prev === 0) {
    if (curr === 0) return { change: '0%', trend: 'flat' }
    return { change: '+100%', trend: 'up' }
  }
  const diff = ((curr - prev) / prev) * 100
  const rounded = Math.round(Math.abs(diff) * 10) / 10
  if (Math.abs(diff) < 0.05) return { change: '0%', trend: 'flat' }
  if (diff > 0) return { change: `+${rounded}%`, trend: 'up' }
  return { change: `-${rounded}%`, trend: 'down' }
}

// 迷你趋势线（纯 SVG sparkline，无第三方依赖）
function Sparkline({ values, color }: { values: number[]; color: string }) {
  if (!values || values.length < 2) return null
  const max = Math.max(...values, 1)
  const min = Math.min(...values, 0)
  const range = max - min || 1
  const w = 88
  const h = 28
  const step = w / (values.length - 1)
  const points = values
    .map((v, i) => `${(i * step).toFixed(2)},${(h - ((v - min) / range) * h).toFixed(2)}`)
    .join(' ')
  const lastX = ((values.length - 1) * step).toFixed(2)
  const lastY = (h - ((values[values.length - 1] - min) / range) * h).toFixed(2)
  // 渐变填充区域
  const areaPoints = `0,${h} ${points} ${lastX},${h}`
  const gradId = `spark-${color.replace(/[^a-z0-9]/gi, '')}`
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="overflow-visible">
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity={0.25} />
          <stop offset="100%" stopColor={color} stopOpacity={0} />
        </linearGradient>
      </defs>
      <polygon points={areaPoints} fill={`url(#${gradId})`} />
      <polyline
        points={points}
        fill="none"
        stroke={color}
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx={lastX} cy={lastY} r={2.2} fill={color} />
    </svg>
  )
}

export function AnalyticsView() {
  const [data, setData] = useState<AnalyticsData | null>(null)
  const [tokenOptimization, setTokenOptimization] = useState<TokenOptimizationData | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)

  // 加载 KPI 数据
  const load = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true)
    else setLoading(true)
    try {
      const [analytics, optimization] = await Promise.all([
        api<AnalyticsData>('/api/analytics').catch(() => null),
        api<TokenOptimizationData>('/api/analytics/token-optimization').catch(() => null),
      ])
      setData(analytics)
      setTokenOptimization(optimization)
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  // 计算 KPI 趋势数据
  const stats = useMemo(() => {
    if (!data) {
      return {
        totalConversations: 0,
        totalTokens: 0,
        activeAgents: 0,
        todayRuns: 0,
        runsTrend: [] as number[],
        tokensTrend: [] as number[],
        successRate: 0,
      }
    }
    const ov = data.overview
    const runsPerDay = data.runsPerDay || []
    return {
      totalConversations: ov.totalConversations,
      totalTokens: ov.totalTokens,
      activeAgents: ov.activeAgents,
      todayRuns: runsPerDay.length ? runsPerDay[runsPerDay.length - 1].runs : 0,
      runsTrend: runsPerDay.map(d => d.runs),
      tokensTrend: runsPerDay.map(d => d.tokens),
      successRate: ov.successRate,
    }
  }, [data])

  // KPI 配置：4 个核心指标卡片
  const kpis = useMemo(() => {
    const runsChange = calcChange(stats.runsTrend)
    const tokensChange = calcChange(stats.tokensTrend)
    // 活跃智能体无时序数据，使用静态展示
    return [
      {
        icon: MessageSquare,
        label: '总对话数',
        value: fmtNum(stats.totalConversations),
        change: runsChange.change,
        trend: runsChange.trend,
        spark: stats.runsTrend,
        color: 'var(--chart-2)',
        gradient: 'from-cyan-500/20 to-cyan-500/5',
        iconBg: 'from-cyan-500 to-blue-600',
      },
      {
        icon: Zap,
        label: 'Token 消耗',
        value: fmtNum(stats.totalTokens),
        change: tokensChange.change,
        trend: tokensChange.trend,
        spark: stats.tokensTrend,
        color: 'var(--chart-4)',
        gradient: 'from-amber-500/20 to-amber-500/5',
        iconBg: 'from-amber-500 to-orange-600',
      },
      {
        icon: Bot,
        label: '活跃智能体',
        value: String(stats.activeAgents),
        change: stats.activeAgents > 0 ? '在线' : '—',
        trend: 'flat' as const,
        spark: stats.runsTrend,
        color: 'var(--chart-3)',
        gradient: 'from-violet-500/20 to-violet-500/5',
        iconBg: 'from-violet-500 to-purple-600',
      },
      {
        icon: Activity,
        label: '今日运行',
        value: fmtNum(stats.todayRuns),
        change: runsChange.change,
        trend: runsChange.trend,
        spark: stats.runsTrend,
        color: 'var(--chart-1)',
        gradient: 'from-emerald-500/20 to-emerald-500/5',
        iconBg: 'from-emerald-500 to-teal-600',
      },
    ]
  }, [stats])

  return (
    <div className="space-y-6">
      {/* Hero - 渐变背景 + 标题 + 刷新 */}
      <div className="relative overflow-hidden rounded-2xl border border-border bg-gradient-to-br from-cyan-500/10 via-blue-500/5 to-teal-500/10 p-6">
        <div className="absolute top-0 right-0 h-32 w-32 rounded-full bg-cyan-500/10 blur-3xl" />
        <div className="absolute bottom-0 left-0 h-24 w-24 rounded-full bg-teal-500/10 blur-2xl" />
        <div className="bg-grid absolute inset-0 opacity-30" />
        <div className="relative flex items-center justify-between gap-4 flex-wrap">
          <div className="space-y-2">
            <div className="flex items-center gap-2 flex-wrap">
              <Badge className="bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 border-0">
                <Sparkles className="h-3 w-3 mr-1" /> 实时
              </Badge>
              <Badge variant="outline" className="font-normal">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 mr-1.5 pulse-ring" />
                数据已同步
              </Badge>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-500 to-teal-600 text-white shadow-lg">
                <BarChart3 className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-2xl font-bold tracking-tight">数据中心</h2>
                <p className="text-xs text-muted-foreground">实时洞察 · 用量分析 · 成本统计</p>
              </div>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={() => load(true)} disabled={refreshing || loading}>
            <RefreshCw className={cn('h-3.5 w-3.5 mr-1.5', (refreshing || loading) && 'animate-spin')} />
            刷新
          </Button>
        </div>
      </div>

      {/* KPI 卡片行 - 4 个核心指标 */}
      {loading ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-32" />)}
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {kpis.map((kpi, i) => {
            const Icon = kpi.icon
            const TrendIcon = kpi.trend === 'up' ? ArrowUpRight : kpi.trend === 'down' ? ArrowDownRight : Minus
            const trendColor = kpi.trend === 'up'
              ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10'
              : kpi.trend === 'down'
                ? 'text-rose-600 dark:text-rose-400 bg-rose-500/10'
                : 'text-muted-foreground bg-muted/60'
            return (
              <Card
                key={i}
                className="relative overflow-hidden card-lift stagger-in border-border/60 py-0"
                style={{ animationDelay: `${i * 60}ms` }}
              >
                <div className={cn('absolute inset-0 bg-gradient-to-br opacity-60', kpi.gradient)} />
                <CardContent className="relative p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className={cn('flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br text-white shadow-sm', kpi.iconBg)}>
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className={cn('inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-medium', trendColor)}>
                      <TrendIcon className="h-2.5 w-2.5" />
                      {kpi.change}
                    </div>
                  </div>
                  <div>
                    <div className="text-2xl font-bold tabular-nums tracking-tight">{kpi.value}</div>
                    <div className="text-[11px] text-muted-foreground mt-0.5">{kpi.label}</div>
                  </div>
                  <div className="flex items-end justify-between">
                    <Sparkline values={kpi.spark} color={kpi.color} />
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      {tokenOptimization && (
        <Card className="border-border/60 py-0">
          <CardContent className="flex flex-wrap items-center gap-x-5 gap-y-2 p-3 text-xs">
            <div className="flex items-center gap-2 font-medium"><Zap className="h-3.5 w-3.5 text-emerald-500" />Token 优化</div>
            <span><span className="text-muted-foreground">节省率 </span><strong className="tabular-nums text-emerald-600 dark:text-emerald-400">{tokenOptimization.aggregate.savingsRate}%</strong></span>
            <span><span className="text-muted-foreground">节省 </span><strong className="tabular-nums">{fmtNum(tokenOptimization.aggregate.savedTokens)}</strong></span>
            <span><span className="text-muted-foreground">回退率 </span><strong className="tabular-nums">{tokenOptimization.aggregate.fallbackRate}%</strong></span>
            <span><span className="text-muted-foreground">质量通过 </span><strong className="tabular-nums">{tokenOptimization.aggregate.quality.passRate}%</strong></span>
            <span className="text-muted-foreground">{fmtNum(tokenOptimization.aggregate.requestCount)} 次优化运行</span>
          </CardContent>
        </Card>
      )}

      {/* Tab 切换：用量分析 / 执行链路 */}
      <Tabs defaultValue="usage" className="space-y-4">
        <TabsList>
          <TabsTrigger value="usage" className="text-xs">
            <BarChart3 className="h-3.5 w-3.5 mr-1.5" />
            用量分析
          </TabsTrigger>
          <TabsTrigger value="traces" className="text-xs">
            <Route className="h-3.5 w-3.5 mr-1.5" />
            执行链路
          </TabsTrigger>
        </TabsList>
        <TabsContent value="usage">
          <UsageView hideHeader />
        </TabsContent>
        <TabsContent value="traces">
          <TraceListView />
        </TabsContent>
      </Tabs>
    </div>
  )
}
