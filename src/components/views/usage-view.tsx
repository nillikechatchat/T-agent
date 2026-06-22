'use client'

// 用量分析视图：复用 analytics-view 的核心内容
import { useEffect, useState } from 'react'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Activity, Zap, TrendingUp, DollarSign, Cpu, Coins } from 'lucide-react'
import {
  ResponsiveContainer, ComposedChart, Bar, Line, BarChart, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip as RTooltip, AreaChart, Area, Legend,
} from 'recharts'

const PIE_COLORS = ['#10b981', '#06b6d4', '#8b5cf6', '#f59e0b', '#ec4899', '#14b8a6']

function fmtNum(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M'
  if (n >= 1_000) return (n / 1_000).toFixed(1) + 'K'
  return String(n)
}

function fmtCost(n: number): string {
  if (n >= 1000) return `¥${(n / 1000).toFixed(1)}K`
  if (n >= 1) return `¥${n.toFixed(2)}`
  if (n > 0) return `¥${n.toFixed(3)}`
  return '免费'
}

export function UsageView() {
  const [data, setData] = useState<any>(null)
  const [costData, setCostData] = useState<any>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    Promise.all([
      api<any>('/api/analytics').catch(() => null),
      api<any>('/api/analytics/cost').catch(() => null),
    ]).then(([a, c]) => { setData(a); setCostData(c) }).finally(() => setLoading(false))
  }, [])

  if (loading) return <div className="space-y-6"><Skeleton className="h-9 w-48" /><div className="grid grid-cols-2 lg:grid-cols-4 gap-3">{Array.from({length:4}).map((_,i)=><Skeleton key={i} className="h-24"/>)}</div><Skeleton className="h-64"/></div>
  if (!data) return <Card className="border-dashed"><CardContent className="py-16 text-center text-sm text-muted-foreground">加载失败</CardContent></Card>

  const ov = data.overview
  const tooltipStyle = { background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: 8, fontSize: 12 }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h2 className="text-2xl font-bold tracking-tight">用量分析</h2>
        <p className="text-sm text-muted-foreground">运行数据、Token 消耗与成本分析</p>
      </div>

      {/* 概览统计 */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { icon: Activity, label: '总运行', value: ov.totalRuns, color: 'emerald' },
          { icon: Zap, label: '成功率', value: `${ov.successRate}%`, color: 'cyan' },
          { icon: Coins, label: '总 Token', value: fmtNum(ov.totalTokens), color: 'amber' },
          { icon: DollarSign, label: '近14天成本', value: fmtCost(costData?.totalCost || 0), color: 'violet' },
        ].map((s, i) => {
          const colors: Record<string,string> = { emerald: 'text-emerald-600 dark:text-emerald-400', cyan: 'text-cyan-600 dark:text-cyan-400', amber: 'text-amber-600 dark:text-amber-400', violet: 'text-violet-600 dark:text-violet-400' }
          return (
            <Card key={i} className="relative overflow-hidden card-lift">
              <CardContent className="p-4">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[10px] text-muted-foreground uppercase tracking-wide">{s.label}</span>
                  <s.icon className={cn('h-4 w-4', colors[s.color])} />
                </div>
                <div className={cn('text-xl font-bold tabular-nums', colors[s.color])}>{s.value}</div>
              </CardContent>
            </Card>
          )
        })}
      </div>

      {/* 运行趋势 */}
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm font-semibold">运行趋势（近14天）</CardTitle></CardHeader>
        <CardContent>
          <ResponsiveContainer width="100%" height={250}>
            <ComposedChart data={data.runsPerDay}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" opacity={0.3} />
              <XAxis dataKey="date" tick={{ fontSize: 10 }} stroke="hsl(var(--muted-foreground))" />
              <YAxis tick={{ fontSize: 10 }} stroke="hsl(var(--muted-foreground))" />
              <RTooltip contentStyle={tooltipStyle} />
              <Bar dataKey="runs" name="运行次数" fill="#10b981" radius={[3,3,0,0]} />
              <Line dataKey="tokens" name="Token" stroke="#f59e0b" strokeWidth={2} />
            </ComposedChart>
          </ResponsiveContainer>
        </CardContent>
      </Card>

      {/* 模型用量 + 成本 */}
      {data.usageByModel && data.usageByModel.length > 0 && (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
            <Card className="lg:col-span-2">
              <CardHeader className="pb-2"><CardTitle className="text-sm font-semibold">Token 分布</CardTitle></CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={220}>
                  <PieChart>
                    <Pie data={data.usageByModel} dataKey="tokens" nameKey="model" cx="50%" cy="50%" innerRadius={50} outerRadius={80} paddingAngle={2} stroke="none">
                      {data.usageByModel.map((_: any, i: number) => <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />)}
                    </Pie>
                    <RTooltip contentStyle={tooltipStyle} />
                  </PieChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
            <Card className="lg:col-span-3">
              <CardHeader className="pb-2"><CardTitle className="text-sm font-semibold">每日 Token 趋势</CardTitle></CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={220}>
                  <AreaChart data={data.tokensByDayModel || []}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" opacity={0.3} />
                    <XAxis dataKey="date" tick={{ fontSize: 10 }} stroke="hsl(var(--muted-foreground))" />
                    <YAxis tick={{ fontSize: 10 }} stroke="hsl(var(--muted-foreground))" tickFormatter={(v) => fmtNum(v)} />
                    <RTooltip contentStyle={tooltipStyle} />
                    {(data.modelNames || []).map((mn: string, i: number) => (
                      <Area key={mn} type="monotone" dataKey={mn} stackId="1" stroke={PIE_COLORS[i % PIE_COLORS.length]} strokeWidth={1.5} fill={PIE_COLORS[i % PIE_COLORS.length]} fillOpacity={0.3} />
                    ))}
                  </AreaChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </div>

          {/* 成本估算 */}
          {costData && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-semibold flex items-center gap-1.5">
                  <DollarSign className="h-3.5 w-3.5 text-amber-500" /> 模型成本估算
                </CardTitle>
                <CardDescription className="text-xs">总成本 {fmtCost(costData.totalCost)} · 月度预估 {fmtCost(costData.monthlyEst)}</CardDescription>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={200}>
                  <BarChart data={costData.dailyCost || []} layout="vertical">
                    <XAxis type="number" tick={{ fontSize: 10 }} stroke="hsl(var(--muted-foreground))" tickFormatter={(v) => `¥${v}`} />
                    <YAxis type="category" dataKey="date" tick={{ fontSize: 10 }} stroke="hsl(var(--muted-foreground))" />
                    <RTooltip contentStyle={tooltipStyle} />
                    <Bar dataKey="cost" name="成本" fill="#f59e0b" radius={[0,3,3,0]} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  )
}
