'use client'

// 用量分析视图：运行数据、Token 消耗与成本分析
// 深色/浅色模式自适应图表样式

import { useEffect, useState } from 'react'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useTooltipStyle, useChartColors, PIE_COLORS } from '@/lib/chart-theme'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Activity, Zap, DollarSign, Cpu, Coins, Route, Server, Gauge, ShieldAlert, Clock3 } from 'lucide-react'
import {
  ResponsiveContainer, ComposedChart, Bar, Line, BarChart, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip as RTooltip, AreaChart, Area,
} from 'recharts'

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

const STRATEGY_LABELS: Record<string, string> = {
  weighted_score: 'MoonBit 综合智能评分',
  latency_first: '最低延迟优先',
  cost_first: '最低成本优先',
  round_robin: '加权负载均衡',
}

const TASK_LABELS: Record<string, string> = {
  general: '通用对话',
  code: '代码研发',
  research: '深度调研',
  analysis: '推理分析',
  creative: '创意写作',
}

export function UsageView({ hideHeader = false }: { hideHeader?: boolean }) {
  const [data, setData] = useState<any>(null)
  const [costData, setCostData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const tooltipStyle = useTooltipStyle()
  const chartColors = useChartColors()

  useEffect(() => {
    Promise.all([
      api<any>('/api/analytics').catch(() => null),
      api<any>('/api/analytics/cost').catch(() => null),
    ]).then(([a, c]) => { setData(a); setCostData(c) }).finally(() => setLoading(false))
  }, [])

  if (loading) return <div className="space-y-6">{!hideHeader && <Skeleton className="h-9 w-48" />}<div className="grid grid-cols-2 lg:grid-cols-4 gap-3">{Array.from({length:4}).map((_,i)=><Skeleton key={i} className="h-24"/>)}</div><Skeleton className="h-64"/></div>
  if (!data) return <Card className="border-dashed"><CardContent className="py-16 text-center text-sm text-muted-foreground">加载失败</CardContent></Card>

  const ov = data.overview
  const routingLoad = data.routingLoad

  return (
    <div className="space-y-6">
      {!hideHeader && (
        <div className="space-y-1">
          <h2 className="text-2xl font-bold tracking-tight">用量分析</h2>
          <p className="text-sm text-muted-foreground">运行数据、Token 消耗与成本分析</p>
        </div>
      )}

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
              <CartesianGrid strokeDasharray="3 3" stroke={chartColors.grid} opacity={0.5} />
              <XAxis dataKey="date" tick={chartColors.tick} stroke={chartColors.axis} />
              <YAxis tick={chartColors.tick} stroke={chartColors.axis} />
              <RTooltip contentStyle={tooltipStyle} />
              <Bar dataKey="runs" name="运行次数" fill="var(--chart-1)" radius={[3,3,0,0]} />
              <Line dataKey="tokens" name="Token" stroke="var(--chart-4)" strokeWidth={2} />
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
                    <CartesianGrid strokeDasharray="3 3" stroke={chartColors.grid} opacity={0.5} />
                    <XAxis dataKey="date" tick={chartColors.tick} stroke={chartColors.axis} />
                    <YAxis tick={chartColors.tick} stroke={chartColors.axis} tickFormatter={(v) => fmtNum(v)} />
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
                <CardDescription className="text-xs">
                  总成本 {fmtCost(costData.totalCost)} · 日均 {fmtCost(costData.dailyAvgCost || 0)} · 月度预估 {fmtCost(costData.monthlyEst)} · 输入 {fmtNum(costData.totalInputTokens || 0)} / 输出 {fmtNum(costData.totalOutputTokens || 0)} Tokens
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={200}>
                  <BarChart data={costData.dailyCost || []} layout="vertical">
                    <XAxis type="number" tick={chartColors.tick} stroke={chartColors.axis} tickFormatter={(v) => `¥${v}`} />
                    <YAxis type="category" dataKey="date" tick={chartColors.tick} stroke={chartColors.axis} />
                    <RTooltip contentStyle={tooltipStyle} />
                    <Bar dataKey="cost" name="成本" fill="var(--chart-4)" radius={[0,3,3,0]} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          )}
        </>
      )}

      {/* 智能路由负载与服务商健康监控 */}
      {routingLoad && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              { icon: Route, label: `网关调用 · ${routingLoad.windowDays || 14}天`, value: fmtNum(routingLoad.totalCalls || 0), hint: `${fmtNum(routingLoad.totalTokens || 0)} Tokens` },
              { icon: ShieldAlert, label: '网关错误率', value: `${routingLoad.errorRate || 0}%`, hint: `${routingLoad.failedCalls || 0} 次失败` },
              { icon: Gauge, label: 'P95 / P99 延迟', value: `${routingLoad.p95LatencyMs || 0}ms`, hint: `P99 ${routingLoad.p99LatencyMs || 0}ms` },
              { icon: DollarSign, label: '网关记录成本', value: fmtCost(routingLoad.totalCost || 0), hint: `P50 ${routingLoad.p50LatencyMs || 0}ms` },
            ].map((item, index) => (
              <Card key={index}>
                <CardContent className="p-4">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10px] text-muted-foreground uppercase tracking-wide">{item.label}</span>
                    <item.icon className="h-4 w-4 text-cyan-500" />
                  </div>
                  <div className="text-xl font-bold tabular-nums">{item.value}</div>
                  <div className="text-[10px] text-muted-foreground mt-0.5">{item.hint}</div>
                </CardContent>
              </Card>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <Card className="lg:col-span-2">
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <CardTitle className="text-sm font-semibold flex items-center gap-1.5">
                    <Route className="h-3.5 w-3.5 text-cyan-500" />
                    智能路由负载与节点健康监控
                  </CardTitle>
                  <CardDescription className="text-xs mt-0.5">
                    当前策略：{STRATEGY_LABELS[routingLoad.strategy] || routingLoad.strategy} · 活跃规则 {routingLoad.activeRouteRules || 0} 条 · 累计调度 {routingLoad.totalCalls || 0} 次
                  </CardDescription>
                </div>
                <Badge className="bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 border-0 text-[10px]">
                  MoonBit Load Balancer
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {(routingLoad.nodes || []).length === 0 ? (
                <div className="py-8 text-center text-xs text-muted-foreground">
                  暂无模型路由节点数据，配置自定义服务商并运行对话后将自动采集负载指标
                </div>
              ) : (
                (routingLoad.nodes || []).slice(0, 8).map((node: any) => (
                  <div
                    key={`${node.providerId}-${node.modelName}`}
                    className="rounded-lg border border-border/60 bg-muted/20 p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2 min-w-0">
                        <Badge
                          className={cn(
                            'h-4 text-[9px] px-1.5 border-0',
                            node.healthy
                              ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                              : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                          )}
                        >
                          {node.healthy ? '健康' : '熔断降级'}
                        </Badge>
                        <span className="text-xs font-medium">{node.providerName}</span>
                        <span className="text-xs font-mono text-muted-foreground truncate">
                          {node.modelName}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 text-[11px] font-mono text-muted-foreground">
                        <span>负载 <strong className="text-foreground">{node.loadShare}%</strong></span>
                        <span>{node.calls} 次</span>
                        <span>成功率 {node.successRate}%</span>
                        <span>均延 {node.avgLatencyMs > 0 ? `${node.avgLatencyMs}ms` : '—'}</span>
                        <span>P95 {node.p95LatencyMs > 0 ? `${node.p95LatencyMs}ms` : '—'}</span>
                      </div>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                      <div
                        className={cn(
                          'h-full rounded-full transition-all',
                          node.healthy
                            ? 'bg-gradient-to-r from-cyan-500 to-emerald-500'
                            : 'bg-rose-500'
                        )}
                        style={{ width: `${Math.max(node.calls > 0 ? 4 : 0, node.loadShare)}%` }}
                      />
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          {/* 服务商与任务场景汇总 */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold flex items-center gap-1.5">
                <Server className="h-3.5 w-3.5 text-violet-500" />
                服务商与场景分布
              </CardTitle>
              <CardDescription className="text-xs">
                按服务商通道与任务类型的流量拆解
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <div className="text-[11px] font-medium text-muted-foreground">服务商流量占比</div>
                {(routingLoad.byProvider || []).length === 0 ? (
                  <div className="text-xs text-muted-foreground py-2">暂无服务商调用记录</div>
                ) : (
                  (routingLoad.byProvider || []).map((p: any) => (
                    <div key={p.providerId} className="space-y-1 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-medium truncate">{p.providerName}</span>
                        <span className="font-mono text-[11px] text-muted-foreground">
                          {p.calls} 次 ({p.loadShare}%) · {fmtNum(p.totalTokens)} T
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                        <div
                          className="h-full rounded-full bg-violet-500"
                          style={{ width: `${Math.max(p.calls > 0 ? 4 : 0, p.loadShare)}%` }}
                        />
                      </div>
                    </div>
                  ))
                )}
              </div>

              {(routingLoad.byTaskType || []).length > 0 && (
                <div className="space-y-2 pt-2 border-t border-border/60">
                  <div className="text-[11px] font-medium text-muted-foreground">任务场景分布</div>
                  {(routingLoad.byTaskType || []).map((t: any) => (
                    <div key={t.taskType} className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">
                        {TASK_LABELS[t.taskType] || t.taskType}
                      </span>
                      <span className="font-mono text-[11px]">
                        {t.calls} 次 ({t.share}%) · {fmtNum(t.tokens)} Tokens
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <Card className="lg:col-span-2">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold flex items-center gap-1.5">
                <Activity className="h-3.5 w-3.5 text-cyan-500" />
                网关调用与失败趋势
              </CardTitle>
              <CardDescription className="text-xs">按 UTC 日期聚合模型调用日志，观察流量、失败与 Token 变化</CardDescription>
            </CardHeader>
            <CardContent>
              <ResponsiveContainer width="100%" height={210}>
                <ComposedChart data={routingLoad.daily || []}>
                  <CartesianGrid strokeDasharray="3 3" stroke={chartColors.grid} opacity={0.5} />
                  <XAxis dataKey="date" tick={chartColors.tick} stroke={chartColors.axis} tickFormatter={(value) => String(value).slice(5)} />
                  <YAxis tick={chartColors.tick} stroke={chartColors.axis} />
                  <RTooltip contentStyle={tooltipStyle} />
                  <Bar dataKey="calls" name="调用" fill="var(--chart-1)" radius={[3,3,0,0]} />
                  <Line type="monotone" dataKey="failed" name="失败" stroke="var(--chart-5)" strokeWidth={2} dot={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold flex items-center gap-1.5">
                <ShieldAlert className="h-3.5 w-3.5 text-rose-500" />
                错误分类
              </CardTitle>
              <CardDescription className="text-xs">近窗口失败请求的可归因分布</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {(routingLoad.errorCategories || []).length === 0 ? (
                <div className="py-8 text-center text-xs text-muted-foreground">暂无失败记录</div>
              ) : (
                (routingLoad.errorCategories || []).map((error: any) => (
                  <div key={error.category} className="space-y-1 text-xs">
                    <div className="flex justify-between gap-2">
                      <span className="font-mono truncate">{error.category}</span>
                      <span className="tabular-nums text-muted-foreground">{error.count} · {error.share}%</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                      <div className="h-full rounded-full bg-rose-500" style={{ width: `${error.share}%` }} />
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>

        {(routingLoad.recentErrors || []).length > 0 && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold flex items-center gap-1.5">
                <Clock3 className="h-3.5 w-3.5 text-amber-500" />
                最近异常调用
              </CardTitle>
              <CardDescription className="text-xs">仅展示错误摘要，不包含 API Key、请求正文或用户数据</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="rounded-md border border-border/60 overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="text-[11px]">
                      <TableHead>时间</TableHead>
                      <TableHead>服务商 / 模型</TableHead>
                      <TableHead>智能体</TableHead>
                      <TableHead className="text-right">耗时</TableHead>
                      <TableHead>错误摘要</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {routingLoad.recentErrors.map((error: any) => (
                      <TableRow key={error.id} className="text-xs">
                        <TableCell className="whitespace-nowrap text-muted-foreground">
                          {new Date(error.createdAt).toLocaleString('zh-CN', { hour12: false })}
                        </TableCell>
                        <TableCell className="max-w-[220px]">
                          <div className="font-medium truncate">{error.providerName}</div>
                          <div className="font-mono text-[10px] text-muted-foreground truncate">{error.modelName}</div>
                        </TableCell>
                        <TableCell className="font-mono text-[10px] text-muted-foreground">{error.agentId || 'system'}</TableCell>
                        <TableCell className="text-right font-mono whitespace-nowrap">{error.latencyMs}ms</TableCell>
                        <TableCell className="max-w-[420px]">
                          <span className="line-clamp-2 text-rose-600 dark:text-rose-400" title={error.errorMessage}>
                            {error.errorMessage || '未知错误'}
                          </span>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        )}
        </div>
      )}

      {/* 模型用量与成本全维明细表 */}
      {costData?.costByModel && costData.costByModel.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold flex items-center gap-1.5">
              <Cpu className="h-3.5 w-3.5 text-emerald-500" />
              模型用量与成本精细化明细
            </CardTitle>
            <CardDescription className="text-xs">
              按模型统计输入/输出 Token 消耗、单价（元/百万 Tokens）、累计成本与单次均摊
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="rounded-md border border-border/60 overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="text-[11px]">
                    <TableHead>模型标识</TableHead>
                    <TableHead className="text-right">调用次数</TableHead>
                    <TableHead className="text-right">输入 Tokens</TableHead>
                    <TableHead className="text-right">输出 Tokens</TableHead>
                    <TableHead className="text-right">总 Tokens</TableHead>
                    <TableHead className="text-right">单价 (输入/输出)</TableHead>
                    <TableHead className="text-right">累计成本</TableHead>
                    <TableHead className="text-right">单次均摊</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {costData.costByModel.map((item: any) => {
                    const totalTokens = (item.inputTokens || 0) + (item.outputTokens || 0)
                    const isFree =
                      (item.pricing?.input || 0) === 0 && (item.pricing?.output || 0) === 0
                    return (
                      <TableRow key={item.model} className="text-xs font-mono">
                        <TableCell className="font-medium max-w-[240px] truncate" title={item.model}>
                          {item.model}
                        </TableCell>
                        <TableCell className="text-right">{item.runs}</TableCell>
                        <TableCell className="text-right text-muted-foreground">
                          {fmtNum(item.inputTokens || 0)}
                        </TableCell>
                        <TableCell className="text-right text-muted-foreground">
                          {fmtNum(item.outputTokens || 0)}
                        </TableCell>
                        <TableCell className="text-right font-semibold">
                          {fmtNum(totalTokens)}
                        </TableCell>
                        <TableCell className="text-right text-muted-foreground">
                          {isFree
                            ? '免费/未配置'
                            : `¥${item.pricing.input}/¥${item.pricing.output} /M`}
                        </TableCell>
                        <TableCell className="text-right text-amber-600 dark:text-amber-400 font-semibold">
                          {fmtCost(item.cost || 0)}
                        </TableCell>
                        <TableCell className="text-right text-muted-foreground">
                          {fmtCost(item.avgCostPerRun || 0)}
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
