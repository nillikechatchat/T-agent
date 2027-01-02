'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { useCurrentUserRole } from '@/lib/use-current-user-role'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { toast } from 'sonner'
import { RefreshCw, Zap, AlertTriangle, CheckCircle2 } from 'lucide-react'
import { api } from '@/lib/api'

interface ToolBreakerStatus {
  tool: string
  category: string
  description: string
  failures: number
  tripped: boolean
  remainSec: number
}

interface CircuitBreakerResponse {
  tools: ToolBreakerStatus[]
  trippedCount: number
  totalTools: number
}

interface GatewayRuntimeResponse {
  policy: {
    agentRpm: number
    agentConcurrency: number
    globalRpm: number
    agentDailyTokenBudget: number
    dailyCostBudgetCny: number
    circuitFailureThreshold: number
    circuitCooldownMs: number
  }
  rateLimits: Array<{ agentId: string; requests: number; remaining: number; resetAt: string }>
  activeAgentSlots: Array<{ agentId: string; active: number }>
  circuits: Array<{ key: string; state: 'closed' | 'open' | 'half_open'; consecutiveFailures: number; retryAfter: number }>
}

export function CircuitBreakerSection() {
  const isAdmin = useCurrentUserRole() === 'admin'
  const [data, setData] = useState<CircuitBreakerResponse | null>(null)
  const [gateway, setGateway] = useState<GatewayRuntimeResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const load = useCallback(async (silent = false) => {
    if (!isAdmin) return
    if (silent) {
      setRefreshing(true)
    } else {
      setLoading(true)
    }
    try {
      const result = await api<CircuitBreakerResponse>('/api/tools/circuit-breaker')
      setData(result)
      const gatewayResult = await api<GatewayRuntimeResponse>('/api/gateway/status').catch(() => null)
      setGateway(gatewayResult)
      setLastUpdated(new Date())
    } catch (e) {
      toast.error('加载熔断状态失败', { description: (e as Error).message })
    } finally {
      if (silent) {
        setRefreshing(false)
      } else {
        setLoading(false)
      }
    }
  }, [isAdmin])

  // 首次加载 + 每 10 秒自动刷新
  useEffect(() => {
    if (isAdmin) {
      load()
      timerRef.current = setInterval(() => load(true), 10000)
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current)
    }
  }, [load, isAdmin])

  if (!isAdmin) return null

  const handleManualRefresh = () => {
    load(true)
  }

  return (
    <div className="space-y-4">
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="flex h-6 w-6 items-center justify-center rounded bg-orange-500/15 text-orange-600 dark:text-orange-400">
              <Zap className="h-3.5 w-3.5" />
            </div>
            <div>
              <CardTitle className="text-sm font-semibold">工具熔断器状态</CardTitle>
              <CardDescription className="text-xs mt-0.5">
                监控内置工具的失败次数和熔断状态
              </CardDescription>
            </div>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={handleManualRefresh}
            disabled={refreshing || loading}
            className="h-7 text-[11px]"
          >
            <RefreshCw className={`h-3 w-3 mr-1 ${refreshing ? 'animate-spin' : ''}`} />
            刷新
          </Button>
        </div>
        {/* 汇总统计 */}
        {data && (
          <div className="flex items-center gap-3 mt-2 text-[11px]">
            <span className="text-muted-foreground">共 {data.totalTools} 个工具</span>
            {data.trippedCount > 0 ? (
              <Badge className="h-4 text-[9px] px-1.5 bg-rose-500/15 text-rose-600 dark:text-rose-400 border-0">
                <AlertTriangle className="h-2.5 w-2.5 mr-0.5" />
                {data.trippedCount} 个熔断中
              </Badge>
            ) : (
              <Badge className="h-4 text-[9px] px-1.5 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-0">
                <CheckCircle2 className="h-2.5 w-2.5 mr-0.5" />
                全部正常
              </Badge>
            )}
            {lastUpdated && (
              <span className="text-muted-foreground/70 ml-auto">
                最后更新：{lastUpdated.toLocaleTimeString('zh-CN', { hour12: false })}
              </span>
            )}
          </div>
        )}
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="space-y-2">
            {[1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : !data || data.tools.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground">
            <Zap className="h-8 w-8 mx-auto mb-2 opacity-40" />
            <p className="text-sm">暂无工具熔断数据</p>
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-[180px]">工具名</TableHead>
                <TableHead className="w-[120px]">分类</TableHead>
                <TableHead>说明</TableHead>
                <TableHead className="text-right w-[100px]">失败次数</TableHead>
                <TableHead className="text-center w-[100px]">状态</TableHead>
                <TableHead className="text-right w-[120px]">剩余冷却</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.tools.map((t) => (
                <TableRow key={t.tool}>
                  <TableCell className="font-mono text-xs font-medium">{t.tool}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{t.category}</TableCell>
                  <TableCell className="text-xs text-muted-foreground truncate max-w-[280px]" title={t.description}>
                    {t.description || '—'}
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-xs">
                    <span className={t.failures > 0 ? 'text-amber-600 dark:text-amber-400 font-medium' : 'text-muted-foreground'}>
                      {t.failures}
                    </span>
                  </TableCell>
                  <TableCell className="text-center">
                    {t.tripped ? (
                      <Badge className="h-5 text-[10px] px-1.5 bg-rose-500/15 text-rose-600 dark:text-rose-400 border-0">
                        <AlertTriangle className="h-2.5 w-2.5 mr-0.5" />
                        熔断中
                      </Badge>
                    ) : (
                      <Badge className="h-5 text-[10px] px-1.5 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-0">
                        <CheckCircle2 className="h-2.5 w-2.5 mr-0.5" />
                        正常
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-xs">
                    {t.tripped && t.remainSec > 0 ? (
                      <span className="text-rose-600 dark:text-rose-400 font-medium">
                        {t.remainSec}s
                      </span>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>

    {gateway && (
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <div className="flex h-6 w-6 items-center justify-center rounded bg-cyan-500/15 text-cyan-600 dark:text-cyan-400">
              <Zap className="h-3.5 w-3.5" />
            </div>
            <div>
              <CardTitle className="text-sm font-semibold">模型网关运行态</CardTitle>
              <CardDescription className="text-xs mt-0.5">
                Agent {gateway.policy.agentRpm} RPM / 并发 {gateway.policy.agentConcurrency} · 全局 {gateway.policy.globalRpm} RPM · 连续 {gateway.policy.circuitFailureThreshold} 次失败熔断 {Math.round(gateway.policy.circuitCooldownMs / 1000)}s
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="rounded-lg border bg-muted/20 p-3">
              <div className="text-muted-foreground">活跃并发槽位</div>
              <div className="text-lg font-semibold tabular-nums">{gateway.activeAgentSlots.reduce((sum, item) => sum + item.active, 0)}</div>
            </div>
            <div className="rounded-lg border bg-muted/20 p-3">
              <div className="text-muted-foreground">熔断节点</div>
              <div className="text-lg font-semibold tabular-nums text-rose-500">{gateway.circuits.filter((item) => item.state === 'open').length}</div>
            </div>
            <div className="rounded-lg border bg-muted/20 p-3">
              <div className="text-muted-foreground">Agent Token 日预算</div>
              <div className="text-lg font-semibold tabular-nums">{gateway.policy.agentDailyTokenBudget > 0 ? gateway.policy.agentDailyTokenBudget.toLocaleString() : '未启用'}</div>
            </div>
            <div className="rounded-lg border bg-muted/20 p-3">
              <div className="text-muted-foreground">平台日成本预算</div>
              <div className="text-lg font-semibold tabular-nums">{gateway.policy.dailyCostBudgetCny > 0 ? `¥${gateway.policy.dailyCostBudgetCny}` : '未启用'}</div>
            </div>
          </div>

          {gateway.circuits.length > 0 && (
            <div className="rounded-md border overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="text-[11px]">
                    <TableHead>服务商 / 模型</TableHead>
                    <TableHead>状态</TableHead>
                    <TableHead className="text-right">连续失败</TableHead>
                    <TableHead className="text-right">恢复倒计时</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {gateway.circuits.map((circuit) => (
                    <TableRow key={circuit.key} className="text-xs">
                      <TableCell className="font-mono">{circuit.key}</TableCell>
                      <TableCell>
                        <Badge className={circuit.state === 'open' ? 'bg-rose-500/15 text-rose-500 border-0' : 'bg-amber-500/15 text-amber-600 border-0'}>
                          {circuit.state === 'open' ? '熔断中' : circuit.state === 'half_open' ? '探测恢复' : '已恢复'}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{circuit.consecutiveFailures}</TableCell>
                      <TableCell className="text-right tabular-nums">{circuit.retryAfter > 0 ? `${circuit.retryAfter}s` : '—'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}

          {gateway.rateLimits.length > 0 && (
            <div className="space-y-2">
              <div className="text-[11px] font-medium text-muted-foreground">当前分钟窗口</div>
              {gateway.rateLimits.slice(0, 8).map((limit) => (
                <div key={limit.agentId} className="flex items-center justify-between gap-3 text-xs">
                  <span className="font-mono truncate">{limit.agentId}</span>
                  <span className="tabular-nums text-muted-foreground">{limit.requests} 次 · 剩余 {limit.remaining}</span>
                </div>
              ))}
            </div>
          )}

          {gateway.circuits.length === 0 && gateway.rateLimits.length === 0 && gateway.activeAgentSlots.length === 0 && (
            <div className="py-4 text-center text-xs text-muted-foreground">暂无活跃限流或熔断，模型通道运行正常</div>
          )}
        </CardContent>
      </Card>
    )}
    </div>
  )
}
