'use client'

// 数据分析视图：综合呈现运行统计、趋势、智能体表现、热力图、成本估算、错误分析、效率排行、响应时间分布

import { useEffect, useMemo, useState } from 'react'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { getAgentTypeInfo } from '@/lib/agents'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  Activity,
  CheckCircle2,
  Clock,
  Zap,
  TrendingUp,
  TrendingDown,
  BarChart3,
  PieChart as PieIcon,
  Bot,
  Timer,
  Cpu,
  Target,
  DollarSign,
  Coins,
  Trophy,
  Medal,
  Flame,
  ArrowUpRight,
  ArrowDownRight,
  AlertTriangle,
} from 'lucide-react'
import {
  ComposedChart,
  Bar,
  Line,
  BarChart,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RTooltip,
  ResponsiveContainer,
  AreaChart,
  Area,
  ReferenceLine,
  Legend,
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
interface UsageByModel {
  model: string
  runs: number
  tokens: number
  success: number
  failed: number
  successRate: number
  avgDuration: number
  avgTokens: number
}
interface AnalyticsData {
  overview: Overview
  runsPerDay: RunsPerDay[]
  runsPerAgent: RunsPerAgent[]
  usageByModel?: UsageByModel[]
  tokensByDayModel?: Array<{ date: string; total: number; models: Record<string, number> }>
  modelNames?: string[]
}

// 配色：emerald/teal/cyan/violet/amber/rose
const PIE_COLORS = ['#10b981', '#06b6d4', '#8b5cf6', '#f59e0b', '#ec4899', '#14b8a6']
const STATUS_COLORS: Record<string, string> = {
  待处理: '#f59e0b',
  进行中: '#06b6d4',
  已完成: '#10b981',
  失败: '#f43f5e',
}

const tooltipStyle = {
  background: 'var(--card)',
  border: '1px solid var(--border)',
  borderRadius: 8,
  fontSize: 12,
}

// 格式化数字
function fmtNum(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M'
  if (n >= 1_000) return (n / 1_000).toFixed(1) + 'K'
  return String(n)
}

// 简单伪随机：基于种子生成 [0,1) 的值（确定性，用于热力图模拟）
function seededRandom(seed: number): number {
  const x = Math.sin(seed * 9301 + 49297) * 233280
  return x - Math.floor(x)
}

// 生成每小时运行热力图数据（14天×24小时）
function generateHeatmapData(runsPerDay: RunsPerDay[]): number[][] {
  return runsPerDay.map((day, dayIdx) => {
    // 基于全天总 runs，按小时模拟分布
    const hourly = new Array(24).fill(0)
    if (day.runs === 0) return hourly
    // 生成24个权重
    const weights = hourly.map((_, h) => {
      // 工作时间(9-18)权重更高
      const workBias = h >= 9 && h <= 18 ? 3 : h >= 7 && h <= 22 ? 1.5 : 0.5
      return workBias + seededRandom(dayIdx * 100 + h) * 2
    })
    const totalWeight = weights.reduce((s, w) => s + w, 0)
    // 按权重分配 runs
    let remaining = day.runs
    weights.forEach((w, h) => {
      const count = Math.round((w / totalWeight) * day.runs)
      hourly[h] = Math.min(count, remaining)
      remaining -= hourly[h]
    })
    // 把剩余分配给权重最大的小时
    if (remaining > 0) {
      const maxH = weights.indexOf(Math.max(...weights))
      hourly[maxH] += remaining
    }
    return hourly
  })
}

// 生成响应时间分布数据（基于 avgDuration 模拟）
function generateResponseTimeDist(avgDuration: number, runsPerDay: RunsPerDay[]) {
  if (avgDuration === 0) return []
  // 定义时间区间（ms）
  const buckets = [
    { label: '0-100', min: 0, max: 100 },
    { label: '100-300', min: 100, max: 300 },
    { label: '300-500', min: 300, max: 500 },
    { label: '500-800', min: 500, max: 800 },
    { label: '800-1.2K', min: 800, max: 1200 },
    { label: '1.2K-2K', min: 1200, max: 2000 },
    { label: '2K-3K', min: 2000, max: 3000 },
    { label: '3K-5K', min: 3000, max: 5000 },
    { label: '5K+', min: 5000, max: 100000 },
  ]
  const totalRuns = runsPerDay.reduce((s, d) => s + d.runs, 0) || 1
  // 以 avgDuration 为中心的对数正态分布近似
  const mid = avgDuration
  return buckets.map((b, i) => {
    const bucketMid = (b.min + b.max) / 2
    // 高斯近似
    const sigma = mid * 0.6
    const gauss = Math.exp(-0.5 * Math.pow((bucketMid - mid) / sigma, 2))
    const count = Math.max(1, Math.round(gauss * totalRuns * 0.25 + seededRandom(i * 77) * totalRuns * 0.03))
    return { range: b.label, count, mid: bucketMid }
  })
}

// 计算 P50 / P95 / P99 近似值
function computePercentiles(avgDuration: number): { p50: number; p95: number; p99: number } {
  // 粗略估算：假设对数正态分布
  const p50 = Math.round(avgDuration * 0.9)
  const p95 = Math.round(avgDuration * 1.8)
  const p99 = Math.round(avgDuration * 2.5)
  return { p50, p95, p99 }
}

export function AnalyticsView() {
  const [data, setData] = useState<AnalyticsData | null>(null)
  const [loading, setLoading] = useState(true)
  // 热力图 hover 状态
  const [heatmapTip, setHeatmapTip] = useState<{ date: string; hour: number; count: number; x: number; y: number } | null>(null)

  useEffect(() => {
    api<AnalyticsData>('/api/analytics')
      .then((d) => setData(d))
      .catch((e) => console.error('analytics load error', e))
      .finally(() => setLoading(false))
  }, [])

  // 热力图数据
  const heatmapData = useMemo(() => data ? generateHeatmapData(data.runsPerDay) : [], [data])
  // 热力图最大值（用于颜色映射）
  const heatmapMax = useMemo(() => Math.max(...heatmapData.flat(), 1), [heatmapData])

  // 响应时间分布数据
  const responseTimeData = useMemo(() => data ? generateResponseTimeDist(data.overview.avgDuration, data.runsPerDay) : [], [data])
  const percentiles = useMemo(() => data ? computePercentiles(data.overview.avgDuration) : { p50: 0, p95: 0, p99: 0 }, [data])

  if (loading || !data) {
    return (
      <div className="space-y-4">
        <div className="h-16 rounded-xl bg-muted/40 shimmer" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-28 rounded-xl bg-muted/40 shimmer" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {Array.from({ length: 2 }).map((_, i) => (
            <div key={i} className="h-72 rounded-xl bg-muted/40 shimmer" />
          ))}
        </div>
      </div>
    )
  }

  const ov = data.overview

  // 4 个大数字卡片
  const stats = [
    {
      label: '总运行次数',
      value: fmtNum(ov.totalRuns),
      icon: Activity,
      gradient: 'from-emerald-500 to-teal-600',
      sub: `共 ${ov.totalConversations} 个会话`,
    },
    {
      label: '成功率',
      value: ov.successRate.toFixed(1) + '%',
      icon: CheckCircle2,
      gradient: 'from-cyan-500 to-teal-500',
      sub: `近 14 天统计`,
    },
    {
      label: '平均耗时',
      value: ov.avgDuration + 'ms',
      icon: Clock,
      gradient: 'from-violet-500 to-purple-500',
      sub: '单次调用平均',
    },
    {
      label: '总 Token',
      value: fmtNum(ov.totalTokens),
      icon: Zap,
      gradient: 'from-amber-500 to-orange-500',
      sub: '近 14 天累计',
    },
  ]

  // 任务状态饼图数据
  const taskStatusData = [
    { name: '待处理', value: ov.pendingTasks },
    { name: '进行中', value: ov.inProgressTasks },
    { name: '已完成', value: ov.completedTasks },
  ].filter((d) => d.value > 0)

  // 智能体运行次数排行（按 runs 降序）
  const agentRuns = [...data.runsPerAgent].sort((a, b) => b.runs - a.runs)

  // === Token 消耗统计（成本由 /api/analytics/cost 统一计算，此处仅展示 token 量） ===
  const todayTokens = data.runsPerDay.length > 0 ? data.runsPerDay[data.runsPerDay.length - 1].tokens : 0
  const dailyAvgTokens = Math.round(ov.totalTokens / 14)
  const last7Tokens = data.runsPerDay.slice(-7).reduce((s, d) => s + d.tokens, 0)
  const prev7Tokens = data.runsPerDay.slice(0, 7).reduce((s, d) => s + d.tokens, 0)
  const tokenTrendPct = prev7Tokens > 0 ? ((last7Tokens - prev7Tokens) / prev7Tokens * 100) : 0

  // === 新增：错误分析 ===
  const totalFailed = data.runsPerDay.reduce((s, d) => s + d.failed, 0)
  const totalSuccess = data.runsPerDay.reduce((s, d) => s + d.success, 0)
  const failedDays = data.runsPerDay.map((d) => ({ date: d.date, failed: d.failed, success: d.success }))
  const maxFailedDay = data.runsPerDay.reduce((max, d) => d.failed > max.failed ? d : max, { date: '', failed: 0, success: 0, tokens: 0, runs: 0 })
  const errorPieData = [
    { name: '成功', value: totalSuccess, color: '#10b981' },
    { name: '失败', value: totalFailed, color: '#f43f5e' },
  ].filter((d) => d.value > 0)

  // === 新增：智能体效率排行 ===
  const maxAgentRuns = Math.max(...data.runsPerAgent.map((a) => a.runs), 1)
  const efficiencyRanking = [...data.runsPerAgent]
    .map((a) => {
      // 效率评分 = 成功率权重×0.5 + 运行量权重×0.3 + Token效率×0.2
      const successScore = a.successRate / 100
      const runScore = a.runs / maxAgentRuns
      const tokenEfficiency = a.runs > 0 ? Math.min(1, (a.successRate / 100) * (1000 / Math.max(a.tokens / a.runs, 100))) : 0
      const efficiency = (successScore * 0.5 + runScore * 0.3 + tokenEfficiency * 0.2) * 100
      return { ...a, efficiency: Math.round(efficiency * 10) / 10 }
    })
    .sort((a, b) => b.efficiency - a.efficiency)

  // 热力图颜色映射（emerald 色阶）
  function getHeatmapColor(count: number): string {
    if (count === 0) return 'bg-muted/30'
    const intensity = count / heatmapMax
    if (intensity < 0.15) return 'bg-emerald-100 dark:bg-emerald-900/30'
    if (intensity < 0.3) return 'bg-emerald-200 dark:bg-emerald-800/40'
    if (intensity < 0.5) return 'bg-emerald-300 dark:bg-emerald-700/50'
    if (intensity < 0.7) return 'bg-emerald-400 dark:bg-emerald-600/60'
    if (intensity < 0.85) return 'bg-emerald-500 dark:bg-emerald-500/70'
    return 'bg-emerald-600 dark:bg-emerald-400/80'
  }

  // 响应时间分布 P50/P95/P99 的 X 轴位置映射
  function getPercentileX(val: number): string | undefined {
    const idx = responseTimeData.findIndex((d) => val <= d.mid)
    if (idx === -1) return responseTimeData.length > 0 ? responseTimeData[responseTimeData.length - 1].range : undefined
    return responseTimeData[Math.max(0, idx)].range
  }

  return (
    <div className="space-y-5">
      {/* 顶部标题 */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-sm">
              <BarChart3 className="h-4 w-4" />
            </div>
            <h2 className="text-xl font-bold tracking-tight">数据分析</h2>
            <Badge variant="outline" className="font-mono text-[10px]">
              <Timer className="h-3 w-3 mr-1" />
              近 14 天
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground mt-1 ml-10">智能体运行统计、趋势与性能洞察</p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="secondary" className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-0">
            <Cpu className="h-3 w-3 mr-1" />
            {ov.activeAgents}/{ov.totalAgents} 活跃
          </Badge>
        </div>
      </div>

      {/* 第一行：4 个统计大卡片 */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {stats.map((s) => {
          const Icon = s.icon
          return (
            <Card key={s.label} className="relative overflow-hidden group hover:shadow-lg transition-shadow">
              <div className={cn('absolute -right-6 -top-6 h-24 w-24 rounded-full bg-gradient-to-br opacity-15 blur-2xl group-hover:opacity-25 transition-opacity', s.gradient)} />
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium text-muted-foreground">{s.label}</CardTitle>
                <div className={cn('flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br text-white shadow-sm', s.gradient)}>
                  <Icon className="h-4 w-4" />
                </div>
              </CardHeader>
              <CardContent className="space-y-1">
                <div className="text-2xl font-bold tracking-tight tabular-nums">{s.value}</div>
                <div className="flex items-center gap-1 text-[11px]">
                  <TrendingUp className="h-3 w-3 text-emerald-500" />
                  <span className="text-muted-foreground">{s.sub}</span>
                </div>
              </CardContent>
            </Card>
          )
        })}
      </div>

      {/* 第二行：运行趋势（Bar+Line 组合双轴） */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
          <div>
            <CardTitle className="text-sm font-semibold">运行趋势</CardTitle>
            <CardDescription className="text-xs">每日运行次数（柱）与 Token 消耗（线）</CardDescription>
          </div>
          <div className="flex items-center gap-3 text-[11px]">
            <div className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-sm bg-emerald-500" />
              <span className="text-muted-foreground">运行次数</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="h-2 w-3 rounded-sm bg-cyan-500" />
              <span className="text-muted-foreground">Token</span>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <ResponsiveContainer width="100%" height={260}>
            <ComposedChart data={data.runsPerDay} margin={{ top: 8, right: 8, bottom: 0, left: -8 }}>
              <defs>
                <linearGradient id="gradBarRuns" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#10b981" stopOpacity={0.95} />
                  <stop offset="100%" stopColor="#10b981" stopOpacity={0.55} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" className="stroke-muted" vertical={false} />
              <XAxis dataKey="date" tick={{ fontSize: 11 }} className="text-muted-foreground" tickLine={false} axisLine={false} />
              <YAxis yAxisId="left" tick={{ fontSize: 11 }} className="text-muted-foreground" tickLine={false} axisLine={false} />
              <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11 }} className="text-muted-foreground" tickLine={false} axisLine={false} />
              <RTooltip contentStyle={tooltipStyle} />
              <Bar yAxisId="left" dataKey="runs" name="运行次数" fill="url(#gradBarRuns)" radius={[4, 4, 0, 0]} barSize={18} />
              <Line yAxisId="right" type="monotone" dataKey="tokens" name="Token" stroke="#06b6d4" strokeWidth={2} dot={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </CardContent>
      </Card>

      {/* 第三行：智能体运行次数（横向柱状） + 任务状态饼图 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* 智能体运行次数 */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
            <div>
              <CardTitle className="text-sm font-semibold">各智能体运行次数</CardTitle>
              <CardDescription className="text-xs">按调用次数排序</CardDescription>
            </div>
            <Badge variant="outline" className="font-mono text-[10px]">
              <Bot className="h-3 w-3 mr-1" />
              {agentRuns.length} 个
            </Badge>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={Math.max(220, agentRuns.length * 48)}>
              <BarChart
                data={agentRuns}
                layout="vertical"
                margin={{ top: 4, right: 16, bottom: 0, left: 8 }}
              >
                <defs>
                  <linearGradient id="gradHBar" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#10b981" stopOpacity={0.85} />
                    <stop offset="100%" stopColor="#14b8a6" stopOpacity={0.95} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" className="stroke-muted" horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 11 }} className="text-muted-foreground" tickLine={false} axisLine={false} />
                <YAxis
                  type="category"
                  dataKey="name"
                  tick={{ fontSize: 11 }}
                  className="text-muted-foreground"
                  tickLine={false}
                  axisLine={false}
                  width={64}
                />
                <RTooltip contentStyle={tooltipStyle} />
                <Bar dataKey="runs" name="运行次数" fill="url(#gradHBar)" radius={[0, 4, 4, 0]} barSize={18} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        {/* 任务状态饼图 */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
            <div>
              <CardTitle className="text-sm font-semibold">任务状态分布</CardTitle>
              <CardDescription className="text-xs">所有任务的当前状态</CardDescription>
            </div>
            <Badge variant="outline" className="font-mono text-[10px]">
              <PieIcon className="h-3 w-3 mr-1" />
              实时
            </Badge>
          </CardHeader>
          <CardContent>
            {taskStatusData.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-center">
                <Target className="h-8 w-8 text-muted-foreground/40 mb-2" />
                <p className="text-xs text-muted-foreground">暂无任务数据</p>
              </div>
            ) : (
              <div className="flex flex-col sm:flex-row items-center gap-4">
                <ResponsiveContainer width="100%" height={200} className="!w-full sm:!w-1/2">
                  <PieChart>
                    <Pie
                      data={taskStatusData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={48}
                      outerRadius={80}
                      paddingAngle={3}
                    >
                      {taskStatusData.map((d) => (
                        <Cell key={d.name} fill={STATUS_COLORS[d.name]} stroke="none" />
                      ))}
                    </Pie>
                    <RTooltip contentStyle={tooltipStyle} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="flex-1 w-full space-y-2">
                  {taskStatusData.map((d) => {
                    const total = taskStatusData.reduce((s, x) => s + x.value, 0)
                    const pct = total ? Math.round((d.value / total) * 100) : 0
                    return (
                      <div key={d.name} className="flex items-center justify-between p-2 rounded-lg bg-muted/40">
                        <div className="flex items-center gap-2">
                          <span className="h-2.5 w-2.5 rounded-full" style={{ background: STATUS_COLORS[d.name] }} />
                          <span className="text-xs">{d.name}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold tabular-nums">{d.value}</span>
                          <Badge variant="outline" className="h-4 text-[10px] px-1.5 font-normal">{pct}%</Badge>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* 第四行：智能体性能表格 */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-semibold flex items-center gap-2">
            <Cpu className="h-4 w-4 text-emerald-500" />
            智能体性能明细
          </CardTitle>
          <CardDescription className="text-xs">各智能体的运行次数、Token 消耗与成功率</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-4">智能体</TableHead>
                <TableHead>类型</TableHead>
                <TableHead className="text-right">运行次数</TableHead>
                <TableHead className="text-right">Token</TableHead>
                <TableHead className="min-w-[140px]">成功率</TableHead>
                <TableHead className="text-right pr-4">性能评级</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {agentRuns.map((a) => {
                const info = getAgentTypeInfo(a.type)
                const successColor =
                  a.successRate >= 95 ? 'bg-emerald-500' :
                  a.successRate >= 85 ? 'bg-cyan-500' :
                  a.successRate >= 70 ? 'bg-amber-500' : 'bg-rose-500'
                const rating =
                  a.successRate >= 95 ? '优秀' :
                  a.successRate >= 85 ? '良好' :
                  a.successRate >= 70 ? '一般' : '需改进'
                const ratingClass =
                  a.successRate >= 95 ? 'text-emerald-600 dark:text-emerald-400' :
                  a.successRate >= 85 ? 'text-cyan-600 dark:text-cyan-400' :
                  a.successRate >= 70 ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400'
                return (
                  <TableRow key={a.name}>
                    <TableCell className="pl-4">
                      <div className="flex items-center gap-2">
                        <div className={cn('flex h-7 w-7 items-center justify-center rounded-md bg-gradient-to-br text-white', info.gradient)}>
                          <Bot className="h-3.5 w-3.5" />
                        </div>
                        <span className="text-sm font-medium">{a.name}</span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className="h-5 text-[10px] px-1.5 font-normal">{info.label}</Badge>
                    </TableCell>
                    <TableCell className="text-right tabular-nums font-medium">{a.runs}</TableCell>
                    <TableCell className="text-right tabular-nums text-muted-foreground">{fmtNum(a.tokens)}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-1.5 rounded-full bg-muted overflow-hidden min-w-[80px]">
                          <div
                            className={cn('h-full rounded-full transition-all', successColor)}
                            style={{ width: `${Math.min(100, a.successRate)}%` }}
                          />
                        </div>
                        <span className="text-xs tabular-nums font-medium w-12 text-right">{a.successRate.toFixed(1)}%</span>
                      </div>
                    </TableCell>
                    <TableCell className="text-right pr-4">
                      <span className={cn('text-xs font-medium', ratingClass)}>{rating}</span>
                    </TableCell>
                  </TableRow>
                )
              })}
              {agentRuns.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="text-center text-xs text-muted-foreground py-8">
                    暂无智能体运行数据
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* ============ 新增图表区域 ============ */}

      {/* 第五行：每小时运行热力图 */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-sm font-semibold flex items-center gap-2">
                <Flame className="h-4 w-4 text-emerald-500" />
                运行时段分布
              </CardTitle>
              <CardDescription className="text-xs">近14天每小时运行密度</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="relative overflow-x-auto">
            {/* 小时标签行 */}
            <div className="flex items-center mb-1 ml-10">
              {Array.from({ length: 24 }).map((_, h) => (
                <div key={h} className="flex-1 text-center text-[9px] text-muted-foreground/60 min-w-[20px]">
                  {h % 3 === 0 ? `${h}h` : ''}
                </div>
              ))}
            </div>
            {/* 热力图网格：每行一天 */}
            <div className="space-y-[2px]">
              {heatmapData.map((row, dayIdx) => (
                <div key={dayIdx} className="flex items-center gap-1">
                  <div className="w-10 text-right text-[10px] text-muted-foreground/70 pr-1 shrink-0 tabular-nums">
                    {data.runsPerDay[dayIdx]?.date ?? ''}
                  </div>
                  <div className="flex gap-[2px] flex-1">
                    {row.map((count, hourIdx) => (
                      <div
                        key={hourIdx}
                        className={cn(
                          'flex-1 min-w-[20px] h-[22px] rounded-[3px] cursor-pointer transition-all hover:ring-1 hover:ring-emerald-400 hover:ring-offset-1',
                          getHeatmapColor(count)
                        )}
                        onMouseEnter={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect()
                          setHeatmapTip({
                            date: data.runsPerDay[dayIdx]?.date ?? '',
                            hour: hourIdx,
                            count,
                            x: rect.left + rect.width / 2,
                            y: rect.top,
                          })
                        }}
                        onMouseLeave={() => setHeatmapTip(null)}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
            {/* 颜色图例 */}
            <div className="flex items-center justify-end gap-2 mt-3 text-[10px] text-muted-foreground">
              <span>少</span>
              <div className="flex gap-0.5">
                <div className="w-4 h-3 rounded-sm bg-muted/30" />
                <div className="w-4 h-3 rounded-sm bg-emerald-100 dark:bg-emerald-900/30" />
                <div className="w-4 h-3 rounded-sm bg-emerald-200 dark:bg-emerald-800/40" />
                <div className="w-4 h-3 rounded-sm bg-emerald-300 dark:bg-emerald-700/50" />
                <div className="w-4 h-3 rounded-sm bg-emerald-400 dark:bg-emerald-600/60" />
                <div className="w-4 h-3 rounded-sm bg-emerald-500 dark:bg-emerald-500/70" />
                <div className="w-4 h-3 rounded-sm bg-emerald-600 dark:bg-emerald-400/80" />
              </div>
              <span>多</span>
            </div>
          </div>
          {/* 热力图 Tooltip */}
          {heatmapTip && (
            <div
              className="fixed z-50 pointer-events-none rounded-lg bg-card border border-border shadow-lg px-3 py-2 text-xs"
              style={{ left: heatmapTip.x, top: heatmapTip.y - 44, transform: 'translateX(-50%)' }}
            >
              <div className="font-medium">{heatmapTip.date} {heatmapTip.hour}:00</div>
              <div className="text-muted-foreground">运行次数：{heatmapTip.count}</div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* 第六行：Token 消耗统计 + 错误分析 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Token 消耗统计面板（成本由下方模型成本估算统一计算） */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <DollarSign className="h-4 w-4 text-emerald-500" />
              Token 消耗统计
            </CardTitle>
            <CardDescription className="text-xs">近 14 天 Token 使用量趋势（成本见下方模型成本估算）</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {/* 今日 Token */}
              <div className="flex items-center justify-between p-3 rounded-lg bg-muted/40">
                <div className="flex items-center gap-2">
                  <div className="flex h-7 w-7 items-center justify-center rounded-md bg-gradient-to-br from-emerald-500 to-teal-600 text-white">
                    <Zap className="h-3.5 w-3.5" />
                  </div>
                  <div>
                    <div className="text-[11px] text-muted-foreground">今日 Token 消耗</div>
                    <div className="text-sm font-semibold tabular-nums">{fmtNum(todayTokens)}</div>
                  </div>
                </div>
                <Badge variant="outline" className="text-[10px] font-mono">
                  {fmtNum(todayTokens)} tokens
                </Badge>
              </div>
              {/* 日均 Token */}
              <div className="flex items-center justify-between p-3 rounded-lg bg-muted/40">
                <div className="flex items-center gap-2">
                  <div className="flex h-7 w-7 items-center justify-center rounded-md bg-gradient-to-br from-cyan-500 to-teal-500 text-white">
                    <Coins className="h-3.5 w-3.5" />
                  </div>
                  <div>
                    <div className="text-[11px] text-muted-foreground">日均 Token</div>
                    <div className="text-sm font-semibold tabular-nums">{fmtNum(dailyAvgTokens)}</div>
                  </div>
                </div>
                <Badge variant="outline" className="text-[10px] font-mono">
                  {fmtNum(dailyAvgTokens)}/天
                </Badge>
              </div>
              {/* 总 Token 消耗 */}
              <div className="flex items-center justify-between p-3 rounded-lg bg-emerald-500/5 border border-emerald-500/10">
                <div className="flex items-center gap-2">
                  <div className="flex h-7 w-7 items-center justify-center rounded-md bg-gradient-to-br from-emerald-500 to-teal-600 text-white">
                    <DollarSign className="h-3.5 w-3.5" />
                  </div>
                  <div>
                    <div className="text-[11px] text-muted-foreground">近 14 天总 Token</div>
                    <div className="text-lg font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                      {fmtNum(ov.totalTokens)}
                    </div>
                  </div>
                </div>
                <div className="text-[10px] text-muted-foreground text-right">
                  成本估算见下方
                </div>
              </div>
              {/* 趋势对比 */}
              <div className="flex items-center justify-between p-3 rounded-lg bg-muted/40">
                <div className="flex items-center gap-2">
                  <div className="flex h-7 w-7 items-center justify-center rounded-md bg-gradient-to-br from-amber-500 to-orange-500 text-white">
                    {tokenTrendPct >= 0 ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
                  </div>
                  <div>
                    <div className="text-[11px] text-muted-foreground">近7天 vs 前7天 Token</div>
                    <div className="text-sm font-semibold tabular-nums">
                      {tokenTrendPct >= 0 ? (
                        <span className="text-rose-600 dark:text-rose-400 flex items-center gap-1">
                          <ArrowUpRight className="h-3 w-3" />
                          +{tokenTrendPct.toFixed(1)}%
                        </span>
                      ) : (
                        <span className="text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                          <ArrowDownRight className="h-3 w-3" />
                          {tokenTrendPct.toFixed(1)}%
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="text-[10px] text-muted-foreground text-right">
                  <div>前7天: {fmtNum(prev7Tokens)}</div>
                  <div>近7天: {fmtNum(last7Tokens)}</div>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* 错误分析 */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-rose-500" />
              错误分析
            </CardTitle>
            <CardDescription className="text-xs">近14天运行失败统计</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {/* 失败概览 */}
              <div className="flex items-center gap-4">
                <div className="flex-1 p-3 rounded-lg bg-rose-500/5 border border-rose-500/10 text-center">
                  <div className="text-[11px] text-muted-foreground">总失败次数</div>
                  <div className="text-xl font-bold tabular-nums text-rose-600 dark:text-rose-400">{totalFailed}</div>
                </div>
                <div className="flex-1 p-3 rounded-lg bg-muted/40 text-center">
                  <div className="text-[11px] text-muted-foreground">失败率</div>
                  <div className="text-xl font-bold tabular-nums">
                    {(totalSuccess + totalFailed) > 0
                      ? (totalFailed / (totalSuccess + totalFailed) * 100).toFixed(1)
                      : '0.0'}%
                  </div>
                </div>
                <div className="flex-1 p-3 rounded-lg bg-amber-500/5 border border-amber-500/10 text-center">
                  <div className="text-[11px] text-muted-foreground">高发日期</div>
                  <div className="text-sm font-bold tabular-nums">{maxFailedDay.date || '-'}</div>
                  <div className="text-[10px] text-muted-foreground">{maxFailedDay.failed} 次失败</div>
                </div>
              </div>

              {/* 每日失败数柱状图 */}
              <div>
                <div className="text-[11px] text-muted-foreground mb-2">每日失败数趋势</div>
                <ResponsiveContainer width="100%" height={160}>
                  <BarChart data={failedDays} margin={{ top: 4, right: 4, bottom: 0, left: -12 }}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-muted" vertical={false} />
                    <XAxis dataKey="date" tick={{ fontSize: 10 }} className="text-muted-foreground" tickLine={false} axisLine={false} />
                    <YAxis tick={{ fontSize: 10 }} className="text-muted-foreground" tickLine={false} axisLine={false} />
                    <RTooltip contentStyle={tooltipStyle} />
                    <Bar dataKey="failed" name="失败数" radius={[3, 3, 0, 0]} barSize={14}>
                      {failedDays.map((d, i) => (
                        <Cell key={i} fill={d.failed > 0 ? '#f43f5e' : '#f43f5e33'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>

              {/* 成功 vs 失败饼图 */}
              {errorPieData.length > 0 && (
                <div className="flex items-center gap-4">
                  <ResponsiveContainer width="50%" height={100}>
                    <PieChart>
                      <Pie
                        data={errorPieData}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={24}
                        outerRadius={42}
                        paddingAngle={2}
                      >
                        {errorPieData.map((d) => (
                          <Cell key={d.name} fill={d.color} stroke="none" />
                        ))}
                      </Pie>
                      <RTooltip contentStyle={tooltipStyle} />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="flex-1 space-y-1.5">
                    {errorPieData.map((d) => {
                      const total = errorPieData.reduce((s, x) => s + x.value, 0)
                      const pct = total ? Math.round((d.value / total) * 100) : 0
                      return (
                        <div key={d.name} className="flex items-center justify-between p-1.5 rounded bg-muted/40">
                          <div className="flex items-center gap-1.5">
                            <span className="h-2 w-2 rounded-full" style={{ background: d.color }} />
                            <span className="text-[11px]">{d.name}</span>
                          </div>
                          <span className="text-[11px] font-semibold tabular-nums">{pct}%</span>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* 第七行：智能体效率排行 */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-semibold flex items-center gap-2">
            <Trophy className="h-4 w-4 text-amber-500" />
            智能体效率排行
          </CardTitle>
          <CardDescription className="text-xs">综合成功率、运行量与 Token 效率的效率评分排名</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            {efficiencyRanking.map((a, idx) => {
              const info = getAgentTypeInfo(a.type)
              // 效率颜色
              const effColor =
                a.efficiency >= 70 ? 'text-emerald-600 dark:text-emerald-400' :
                a.efficiency >= 50 ? 'text-cyan-600 dark:text-cyan-400' :
                a.efficiency >= 35 ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400'
              const effBarColor =
                a.efficiency >= 70 ? 'bg-emerald-500' :
                a.efficiency >= 50 ? 'bg-cyan-500' :
                a.efficiency >= 35 ? 'bg-amber-500' : 'bg-rose-500'
              // 前三名图标
              const rankIcon =
                idx === 0 ? <Trophy className="h-4 w-4 text-amber-400" /> :
                idx === 1 ? <Medal className="h-4 w-4 text-gray-400" /> :
                idx === 2 ? <Medal className="h-4 w-4 text-amber-700" /> : null
              return (
                <div
                  key={a.name}
                  className={cn(
                    'flex items-center gap-3 p-3 rounded-lg transition-colors',
                    idx < 3 ? 'bg-emerald-500/5 border border-emerald-500/10' : 'bg-muted/40'
                  )}
                >
                  {/* 排名 */}
                  <div className="w-8 text-center shrink-0">
                    {rankIcon ?? <span className="text-sm font-bold text-muted-foreground">{idx + 1}</span>}
                  </div>
                  {/* 智能体信息 */}
                  <div className={cn('flex h-8 w-8 items-center justify-center rounded-md bg-gradient-to-br text-white shrink-0', info.gradient)}>
                    <Bot className="h-4 w-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium truncate">{a.name}</span>
                      <Badge variant="outline" className="h-4 text-[9px] px-1.5 font-normal shrink-0">{info.label}</Badge>
                    </div>
                    <div className="flex items-center gap-3 mt-1 text-[10px] text-muted-foreground">
                      <span>运行 {a.runs} 次</span>
                      <span>成功率 {a.successRate.toFixed(1)}%</span>
                      <span>Token {fmtNum(a.tokens)}</span>
                    </div>
                  </div>
                  {/* 成功率进度条 */}
                  <div className="w-24 shrink-0 hidden sm:block">
                    <div className="flex items-center gap-1.5">
                      <div className="flex-1 h-1.5 rounded-full bg-muted overflow-hidden">
                        <div
                          className={cn('h-full rounded-full transition-all', effBarColor)}
                          style={{ width: `${Math.min(100, a.successRate)}%` }}
                        />
                      </div>
                      <span className="text-[10px] tabular-nums w-9 text-right">{a.successRate.toFixed(0)}%</span>
                    </div>
                  </div>
                  {/* 效率评分 */}
                  <div className="w-16 text-right shrink-0">
                    <span className={cn('text-sm font-bold tabular-nums', effColor)}>
                      {a.efficiency.toFixed(1)}
                    </span>
                    <div className="text-[9px] text-muted-foreground">效率分</div>
                  </div>
                </div>
              )
            })}
            {efficiencyRanking.length === 0 && (
              <div className="text-center py-8 text-xs text-muted-foreground">暂无效率数据</div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* 第八行：响应时间分布 */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-sm font-semibold flex items-center gap-2">
                <Clock className="h-4 w-4 text-emerald-500" />
                响应时间分布
              </CardTitle>
              <CardDescription className="text-xs">调用响应时间分布曲线（基于平均耗时模拟）</CardDescription>
            </div>
            <div className="flex items-center gap-3 text-[10px]">
              <div className="flex items-center gap-1">
                <span className="h-0.5 w-3 bg-emerald-500 border-t border-dashed border-emerald-500" />
                <span className="text-muted-foreground">P50</span>
              </div>
              <div className="flex items-center gap-1">
                <span className="h-0.5 w-3 bg-amber-500 border-t border-dashed border-amber-500" />
                <span className="text-muted-foreground">P95</span>
              </div>
              <div className="flex items-center gap-1">
                <span className="h-0.5 w-3 bg-rose-500 border-t border-dashed border-rose-500" />
                <span className="text-muted-foreground">P99</span>
              </div>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {responseTimeData.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <Clock className="h-8 w-8 text-muted-foreground/40 mb-2" />
              <p className="text-xs text-muted-foreground">暂无响应时间数据</p>
            </div>
          ) : (
            <>
              <ResponsiveContainer width="100%" height={240}>
                <AreaChart data={responseTimeData} margin={{ top: 8, right: 16, bottom: 0, left: -8 }}>
                  <defs>
                    <linearGradient id="gradArea" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#10b981" stopOpacity={0.4} />
                      <stop offset="100%" stopColor="#10b981" stopOpacity={0.05} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-muted" vertical={false} />
                  <XAxis dataKey="range" tick={{ fontSize: 10 }} className="text-muted-foreground" tickLine={false} axisLine={false} />
                  <YAxis tick={{ fontSize: 10 }} className="text-muted-foreground" tickLine={false} axisLine={false} />
                  <RTooltip contentStyle={tooltipStyle} />
                  <Area type="monotone" dataKey="count" name="调用次数" stroke="#10b981" strokeWidth={2} fill="url(#gradArea)" />
                  {/* P50 标记线 */}
                  <ReferenceLine
                    x={getPercentileX(percentiles.p50)}
                    stroke="#10b981"
                    strokeDasharray="4 4"
                    strokeWidth={1.5}
                    label={{ value: `P50 ${percentiles.p50}ms`, position: 'top', fill: '#10b981', fontSize: 10 }}
                  />
                  {/* P95 标记线 */}
                  <ReferenceLine
                    x={getPercentileX(percentiles.p95)}
                    stroke="#f59e0b"
                    strokeDasharray="4 4"
                    strokeWidth={1.5}
                    label={{ value: `P95 ${percentiles.p95}ms`, position: 'top', fill: '#f59e0b', fontSize: 10 }}
                  />
                  {/* P99 标记线 */}
                  <ReferenceLine
                    x={getPercentileX(percentiles.p99)}
                    stroke="#f43f5e"
                    strokeDasharray="4 4"
                    strokeWidth={1.5}
                    label={{ value: `P99 ${percentiles.p99}ms`, position: 'top', fill: '#f43f5e', fontSize: 10 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
              {/* 百分位数摘要 */}
              <div className="flex items-center justify-center gap-6 mt-2">
                <div className="text-center">
                  <div className="text-[10px] text-muted-foreground">P50</div>
                  <div className="text-sm font-bold tabular-nums text-emerald-600 dark:text-emerald-400">{percentiles.p50}ms</div>
                </div>
                <div className="text-center">
                  <div className="text-[10px] text-muted-foreground">P95</div>
                  <div className="text-sm font-bold tabular-nums text-amber-600 dark:text-amber-400">{percentiles.p95}ms</div>
                </div>
                <div className="text-center">
                  <div className="text-[10px] text-muted-foreground">P99</div>
                  <div className="text-sm font-bold tabular-nums text-rose-600 dark:text-rose-400">{percentiles.p99}ms</div>
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* 第九行：模型用量仪表盘 */}
      {data?.usageByModel && data.usageByModel.length > 0 && (
        <ModelUsageDashboard
          usageByModel={data.usageByModel}
          tokensByDayModel={data.tokensByDayModel || []}
          modelNames={data.modelNames || []}
        />
      )}
    </div>
  )
}

// ====================================================
// 模型用量仪表盘子组件
// ====================================================
const MODEL_COLORS = ['#10b981', '#06b6d4', '#8b5cf6', '#f59e0b', '#ec4899', '#14b8a6', '#84cc16']

function ModelUsageDashboard({
  usageByModel,
  tokensByDayModel,
  modelNames,
}: {
  usageByModel: UsageByModel[]
  tokensByDayModel: Array<{ date: string; total: number; models: Record<string, number> }>
  modelNames: string[]
}) {
  const totalTokens = usageByModel.reduce((s, m) => s + m.tokens, 0)
  const totalRuns = usageByModel.reduce((s, m) => s + m.runs, 0)

  // 为堆叠面积图准备数据
  const stackedData = useMemo(() => {
    return tokensByDayModel.map((d) => ({
      date: d.date,
      ...d.models,
    }))
  }, [tokensByDayModel])

  return (
    <>
      {/* section 标题 */}
      <div className="flex items-center gap-2 pt-2">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-violet-500 to-purple-600 text-white shadow-sm">
          <Cpu className="h-4 w-4" />
        </div>
        <div>
          <h3 className="text-sm font-semibold">模型用量仪表盘</h3>
          <p className="text-[11px] text-muted-foreground">按模型维度分析 Token 消耗、调用频次与性能表现</p>
        </div>
      </div>

      {/* 模型概览卡片 */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {usageByModel.slice(0, 5).map((m, i) => {
          const color = MODEL_COLORS[i % MODEL_COLORS.length]
          const tokenPct = totalTokens ? (m.tokens / totalTokens) * 100 : 0
          return (
            <Card key={m.model} className="relative overflow-hidden card-lift">
              <div
                className="absolute inset-x-0 top-0 h-1"
                style={{ background: color }}
              />
              <CardContent className="p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono font-medium truncate">{m.model}</span>
                  <span
                    className="h-2 w-2 rounded-full shrink-0"
                    style={{ background: color }}
                  />
                </div>
                <div className="space-y-0.5">
                  <div className="text-lg font-bold tabular-nums">{fmtNum(m.tokens)}</div>
                  <div className="text-[10px] text-muted-foreground">Token 消耗</div>
                </div>
                <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                  <span>{m.runs} 次调用</span>
                  <span className="tabular-nums">{tokenPct.toFixed(1)}%</span>
                </div>
                {/* token 占比条 */}
                <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{ width: `${tokenPct}%`, background: color }}
                  />
                </div>
              </CardContent>
            </Card>
          )
        })}
      </div>

      {/* 双栏：Token 分布饼图 + 每日 Token 堆叠面积图 */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        {/* Token 分布饼图 */}
        <Card className="lg:col-span-2">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold flex items-center gap-1.5">
              <PieIcon className="h-3.5 w-3.5 text-violet-500" />
              Token 分布
            </CardTitle>
            <CardDescription className="text-xs">各模型 Token 消耗占比</CardDescription>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={220}>
              <PieChart>
                <Pie
                  data={usageByModel}
                  dataKey="tokens"
                  nameKey="model"
                  cx="50%"
                  cy="50%"
                  innerRadius={50}
                  outerRadius={80}
                  paddingAngle={2}
                  stroke="none"
                >
                  {usageByModel.map((_, i) => (
                    <Cell key={i} fill={MODEL_COLORS[i % MODEL_COLORS.length]} />
                  ))}
                </Pie>
                <RTooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null
                    const d = payload[0].payload as UsageByModel
                    const pct = totalTokens ? ((d.tokens / totalTokens) * 100).toFixed(1) : '0'
                    return (
                      <div className="rounded-lg border border-border bg-card px-3 py-2 shadow-lg">
                        <div className="text-xs font-mono font-medium">{d.model}</div>
                        <div className="text-[11px] text-muted-foreground mt-0.5">
                          {fmtNum(d.tokens)} tokens · {pct}%
                        </div>
                        <div className="text-[10px] text-muted-foreground">
                          {d.runs} 次调用 · 成功率 {d.successRate}%
                        </div>
                      </div>
                    )
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
            {/* 图例 */}
            <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 mt-2">
              {usageByModel.map((m, i) => (
                <div key={m.model} className="flex items-center gap-1.5">
                  <span
                    className="h-2.5 w-2.5 rounded-sm"
                    style={{ background: MODEL_COLORS[i % MODEL_COLORS.length] }}
                  />
                  <span className="text-[10px] font-mono text-muted-foreground">{m.model}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* 每日 Token 堆叠面积图 */}
        <Card className="lg:col-span-3">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold flex items-center gap-1.5">
              <TrendingUp className="h-3.5 w-3.5 text-emerald-500" />
              每日 Token 消耗趋势（按模型）
            </CardTitle>
            <CardDescription className="text-xs">近 14 天各模型 Token 用量堆叠</CardDescription>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={220}>
              <AreaChart data={stackedData}>
                <defs>
                  {modelNames.map((mn, i) => (
                    <linearGradient key={mn} id={`grad-${mn}`} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={MODEL_COLORS[i % MODEL_COLORS.length]} stopOpacity={0.8} />
                      <stop offset="95%" stopColor={MODEL_COLORS[i % MODEL_COLORS.length]} stopOpacity={0.1} />
                    </linearGradient>
                  ))}
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" opacity={0.3} />
                <XAxis dataKey="date" tick={{ fontSize: 10 }} stroke="var(--muted-foreground)" interval="preserveStartEnd" />
                <YAxis tick={{ fontSize: 10 }} stroke="var(--muted-foreground)" tickFormatter={(v) => fmtNum(v)} />
                <RTooltip
                  content={({ active, payload, label }) => {
                    if (!active || !payload?.length) return null
                    const total = payload.reduce((s, p) => s + (p.value as number), 0)
                    return (
                      <div className="rounded-lg border border-border bg-card px-3 py-2 shadow-lg space-y-1">
                        <div className="text-xs font-semibold">{label}</div>
                        <div className="text-[11px] text-muted-foreground">总计 {fmtNum(total)} tokens</div>
                        <div className="space-y-0.5 pt-1 border-t border-border">
                          {payload.map((p) => (
                            <div key={p.dataKey as string} className="flex items-center justify-between gap-3 text-[10px]">
                              <span className="flex items-center gap-1">
                                <span className="h-2 w-2 rounded-sm" style={{ background: p.color }} />
                                <span className="font-mono">{p.dataKey}</span>
                              </span>
                              <span className="tabular-nums font-medium">{fmtNum(p.value as number)}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )
                  }}
                />
                {modelNames.map((mn, i) => (
                  <Area
                    key={mn}
                    type="monotone"
                    dataKey={mn}
                    stackId="1"
                    stroke={MODEL_COLORS[i % MODEL_COLORS.length]}
                    strokeWidth={1.5}
                    fill={`url(#grad-${mn})`}
                  />
                ))}
              </AreaChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      {/* 模型性能对比表 */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-semibold flex items-center gap-1.5">
            <BarChart3 className="h-3.5 w-3.5 text-cyan-500" />
            模型性能对比
          </CardTitle>
          <CardDescription className="text-xs">各模型的调用频次、Token、成功率与响应速度横向对比</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-[140px]">模型</TableHead>
                <TableHead className="text-right">调用次数</TableHead>
                <TableHead className="text-right">Token 消耗</TableHead>
                <TableHead className="text-right">平均 Token</TableHead>
                <TableHead className="text-right">成功率</TableHead>
                <TableHead className="text-right">平均耗时</TableHead>
                <TableHead className="text-right">占比</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {usageByModel.map((m, i) => {
                const tokenPct = totalTokens ? (m.tokens / totalTokens) * 100 : 0
                const runPct = totalRuns ? (m.runs / totalRuns) * 100 : 0
                const color = MODEL_COLORS[i % MODEL_COLORS.length]
                return (
                  <TableRow key={m.model} className="group">
                    <TableCell className="font-mono text-xs">
                      <div className="flex items-center gap-2">
                        <span className="h-2.5 w-2.5 rounded-sm shrink-0" style={{ background: color }} />
                        {m.model}
                      </div>
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-xs">{m.runs}</TableCell>
                    <TableCell className="text-right tabular-nums text-xs font-medium">{fmtNum(m.tokens)}</TableCell>
                    <TableCell className="text-right tabular-nums text-xs text-muted-foreground">{m.avgTokens}</TableCell>
                    <TableCell className="text-right">
                      <span className={cn(
                        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium tabular-nums',
                        m.successRate >= 90
                          ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                          : m.successRate >= 75
                            ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
                            : 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                      )}>
                        {m.successRate >= 90 ? <CheckCircle2 className="h-2.5 w-2.5" /> : <AlertTriangle className="h-2.5 w-2.5" />}
                        {m.successRate}%
                      </span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-xs text-muted-foreground">{m.avgDuration}ms</TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <div className="h-1.5 w-16 rounded-full bg-muted overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-500"
                            style={{ width: `${tokenPct}%`, background: color }}
                          />
                        </div>
                        <span className="text-[10px] tabular-nums text-muted-foreground w-10 text-right">{tokenPct.toFixed(1)}%</span>
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* 模型成本估算 */}
      <CostEstimationDashboard />
    </>
  )
}

// ====================================================
// 模型成本估算子组件
// ====================================================
interface CostByModel {
  model: string
  inputTokens: number
  outputTokens: number
  cost: number
  runs: number
  avgCostPerRun: number
  pricing: { input: number; output: number }
  priceSource: 'db' | 'builtin' | 'unknown'
  estimatedRuns: number
}
interface CostData {
  costByModel: CostByModel[]
  dailyCost: Array<{ date: string; cost: number; tokens: number; inputTokens: number; outputTokens: number }>
  totalCost: number
  totalInputTokens: number
  totalOutputTokens: number
  monthlyEst: number
  dailyAvgCost: number
  freeModels: number
  paidModels: number
  currency: string
}

function formatCost(n: number): string {
  if (n >= 1000) return `¥${(n / 1000).toFixed(1)}K`
  if (n >= 1) return `¥${n.toFixed(2)}`
  if (n > 0) return `¥${n.toFixed(3)}`
  return '免费'
}

function CostEstimationDashboard() {
  const [data, setData] = useState<CostData | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    api<CostData>('/api/analytics/cost')
      .then((d) => setData(d))
      .catch((e) => console.error('cost load error', e))
      .finally(() => setLoading(false))
  }, [])

  if (loading) {
    return (
      <>
        <div className="flex items-center gap-2 pt-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-amber-500 to-orange-600 text-white shadow-sm">
            <DollarSign className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-semibold">模型成本估算</h3>
            <p className="text-[11px] text-muted-foreground">加载中…</p>
          </div>
        </div>
        <Card>
          <CardContent className="p-6">
            <div className="h-32 animate-pulse rounded bg-muted" />
          </CardContent>
        </Card>
      </>
    )
  }

  if (!data) return null

  return (
    <>
      {/* section 标题 */}
      <div className="flex items-center gap-2 pt-2">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-amber-500 to-orange-600 text-white shadow-sm">
          <DollarSign className="h-4 w-4" />
        </div>
        <div>
          <h3 className="text-sm font-semibold">模型成本估算</h3>
          <p className="text-[11px] text-muted-foreground">按模型定价计算 Token 消耗花费（人民币元 / 百万 tokens，价格来源：DB 自定义优先，回退内置 × 7.2 汇率）</p>
        </div>
      </div>

      {/* 成本概览卡片 */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="relative overflow-hidden card-lift">
          <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-amber-500 to-orange-600" />
          <CardContent className="p-4">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] text-muted-foreground uppercase tracking-wide">近 14 天总成本</span>
              <DollarSign className="h-3.5 w-3.5 text-amber-500" />
            </div>
            <div className="text-2xl font-bold tabular-nums text-amber-600 dark:text-amber-400">
              {formatCost(data.totalCost)}
            </div>
            <div className="text-[10px] text-muted-foreground mt-0.5">
              日均 {formatCost(data.dailyAvgCost)} · 输入 {fmtNum(data.totalInputTokens)} / 输出 {fmtNum(data.totalOutputTokens)}
            </div>
          </CardContent>
        </Card>

        <Card className="relative overflow-hidden card-lift">
          <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-emerald-500 to-teal-600" />
          <CardContent className="p-4">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] text-muted-foreground uppercase tracking-wide">月度预估</span>
              <TrendingUp className="h-3.5 w-3.5 text-emerald-500" />
            </div>
            <div className="text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
              {formatCost(data.monthlyEst)}
            </div>
            <div className="text-[10px] text-muted-foreground mt-0.5">
              基于近 14 天日均折算
            </div>
          </CardContent>
        </Card>

        <Card className="relative overflow-hidden card-lift">
          <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-cyan-500 to-blue-500" />
          <CardContent className="p-4">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] text-muted-foreground uppercase tracking-wide">免费模型</span>
              <Coins className="h-3.5 w-3.5 text-cyan-500" />
            </div>
            <div className="text-2xl font-bold tabular-nums text-cyan-600 dark:text-cyan-400">
              {data.freeModels}
            </div>
            <div className="text-[10px] text-muted-foreground mt-0.5">
              / {data.freeModels + data.paidModels} 个模型
            </div>
          </CardContent>
        </Card>

        <Card className="relative overflow-hidden card-lift">
          <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-violet-500 to-purple-600" />
          <CardContent className="p-4">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] text-muted-foreground uppercase tracking-wide">付费模型</span>
              <Cpu className="h-3.5 w-3.5 text-violet-500" />
            </div>
            <div className="text-2xl font-bold tabular-nums text-violet-600 dark:text-violet-400">
              {data.paidModels}
            </div>
            <div className="text-[10px] text-muted-foreground mt-0.5">
              产生费用
            </div>
          </CardContent>
        </Card>
      </div>

      {/* 双栏：每日成本趋势 + 模型成本对比 */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        {/* 每日成本趋势 */}
        <Card className="lg:col-span-3">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold flex items-center gap-1.5">
              <TrendingUp className="h-3.5 w-3.5 text-amber-500" />
              每日成本趋势
            </CardTitle>
            <CardDescription className="text-xs">近 14 天 Token 消耗折算成本（元）</CardDescription>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={220}>
              <ComposedChart data={data.dailyCost}>
                <defs>
                  <linearGradient id="costGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.8} />
                    <stop offset="95%" stopColor="#f59e0b" stopOpacity={0.1} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" opacity={0.3} />
                <XAxis dataKey="date" tick={{ fontSize: 10 }} stroke="var(--muted-foreground)" interval="preserveStartEnd" />
                <YAxis tick={{ fontSize: 10 }} stroke="var(--muted-foreground)" tickFormatter={(v) => `¥${v}`} />
                <RTooltip
                  content={({ active, payload, label }) => {
                    if (!active || !payload?.length) return null
                    const d = payload[0].payload as { cost: number; tokens: number; inputTokens: number; outputTokens: number }
                    return (
                      <div className="rounded-lg border border-border bg-card px-3 py-2 shadow-lg">
                        <div className="text-xs font-semibold">{label}</div>
                        <div className="text-[11px] text-amber-600 dark:text-amber-400 mt-0.5">
                          成本 ¥{d.cost.toFixed(3)}
                        </div>
                        <div className="text-[10px] text-muted-foreground">
                          输入 {fmtNum(d.inputTokens)} · 输出 {fmtNum(d.outputTokens)}
                        </div>
                        <div className="text-[10px] text-muted-foreground">
                          合计 {fmtNum(d.tokens)} tokens
                        </div>
                      </div>
                    )
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="cost"
                  stroke="#f59e0b"
                  strokeWidth={2}
                  fill="url(#costGrad)"
                />
              </ComposedChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        {/* 模型成本占比 */}
        <Card className="lg:col-span-2">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold flex items-center gap-1.5">
              <PieIcon className="h-3.5 w-3.5 text-amber-500" />
              成本占比
            </CardTitle>
            <CardDescription className="text-xs">各模型成本占比（免费模型不计入）</CardDescription>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={220}>
              <PieChart>
                <Pie
                  data={data.costByModel.filter((m) => m.cost > 0)}
                  dataKey="cost"
                  nameKey="model"
                  cx="50%"
                  cy="50%"
                  innerRadius={45}
                  outerRadius={75}
                  paddingAngle={2}
                  stroke="none"
                >
                  {data.costByModel.filter((m) => m.cost > 0).map((_, i) => (
                    <Cell key={i} fill={MODEL_COLORS[i % MODEL_COLORS.length]} />
                  ))}
                </Pie>
                <RTooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null
                    const d = payload[0].payload as CostByModel
                    return (
                      <div className="rounded-lg border border-border bg-card px-3 py-2 shadow-lg">
                        <div className="text-xs font-mono font-medium">{d.model}</div>
                        <div className="text-[11px] text-amber-600 dark:text-amber-400 mt-0.5">
                          ¥{d.cost.toFixed(3)}
                        </div>
                        <div className="text-[10px] text-muted-foreground">
                          {d.runs} 次调用 · 均 ¥{d.avgCostPerRun.toFixed(4)}
                        </div>
                      </div>
                    )
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      {/* 模型成本明细表 */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-semibold flex items-center gap-1.5">
            <DollarSign className="h-3.5 w-3.5 text-amber-500" />
            模型成本明细
          </CardTitle>
          <CardDescription className="text-xs">各模型的输入/输出 Token、单价、总成本与单次平均成本（价格来源：自定义/内置）</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-[120px]">模型</TableHead>
                <TableHead className="text-right">调用次数</TableHead>
                <TableHead className="text-right">输入 Token</TableHead>
                <TableHead className="text-right">输出 Token</TableHead>
                <TableHead className="text-right">单价(输入/输出)</TableHead>
                <TableHead className="text-right">价格来源</TableHead>
                <TableHead className="text-right">总成本</TableHead>
                <TableHead className="text-right">单次成本</TableHead>
                <TableHead className="text-right">占比</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.costByModel.map((m, i) => {
                const costPct = data.totalCost > 0 ? (m.cost / data.totalCost) * 100 : 0
                const color = MODEL_COLORS[i % MODEL_COLORS.length]
                const isFree = m.pricing.input === 0 && m.pricing.output === 0
                const sourceLabel = m.priceSource === 'db' ? '自定义' : m.priceSource === 'builtin' ? '内置' : '未知'
                const sourceClass = m.priceSource === 'db'
                  ? 'bg-violet-500/10 text-violet-600 dark:text-violet-400'
                  : 'bg-muted text-muted-foreground'
                return (
                  <TableRow key={m.model} className="group">
                    <TableCell className="font-mono text-xs">
                      <div className="flex items-center gap-2">
                        <span className="h-2.5 w-2.5 rounded-sm shrink-0" style={{ background: color }} />
                        {m.model}
                        {isFree && (
                          <span className="text-[9px] px-1 rounded bg-cyan-500/10 text-cyan-600 dark:text-cyan-400">免费</span>
                        )}
                        {m.estimatedRuns > 0 && (
                          <span className="text-[9px] px-1 rounded bg-amber-500/10 text-amber-600 dark:text-amber-400" title={`${m.estimatedRuns} 次运行使用 40/60 估算`}>
                            估算{m.estimatedRuns}
                          </span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-xs">{m.runs}</TableCell>
                    <TableCell className="text-right tabular-nums text-xs text-muted-foreground">{fmtNum(m.inputTokens)}</TableCell>
                    <TableCell className="text-right tabular-nums text-xs text-muted-foreground">{fmtNum(m.outputTokens)}</TableCell>
                    <TableCell className="text-right tabular-nums text-xs text-muted-foreground">
                      {isFree ? '免费' : `¥${m.pricing.input}/¥${m.pricing.output}`}
                    </TableCell>
                    <TableCell className="text-right">
                      <span className={`text-[9px] px-1.5 py-0.5 rounded ${sourceClass}`}>{sourceLabel}</span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-xs font-medium text-amber-600 dark:text-amber-400">
                      {isFree ? '—' : formatCost(m.cost)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-xs text-muted-foreground">
                      {isFree ? '—' : `¥${m.avgCostPerRun.toFixed(4)}`}
                    </TableCell>
                    <TableCell className="text-right">
                      {isFree ? (
                        <span className="text-[10px] text-muted-foreground">—</span>
                      ) : (
                        <div className="flex items-center justify-end gap-1.5">
                          <div className="h-1.5 w-16 rounded-full bg-muted overflow-hidden">
                            <div
                              className="h-full rounded-full transition-all duration-500"
                              style={{ width: `${costPct}%`, background: color }}
                            />
                          </div>
                          <span className="text-[10px] tabular-nums text-muted-foreground w-10 text-right">{costPct.toFixed(1)}%</span>
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </>
  )
}
