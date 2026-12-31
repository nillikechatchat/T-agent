'use client'

// 智能体对比视图：选择 2-4 个智能体并排对比配置、性能、能力
// 包含：顶部选择器、对比卡片、能力雷达图、配置对比表、成功率柱状图

import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useAppStore } from '@/lib/store'
import { getAgentTypeInfo, AGENT_TYPES } from '@/lib/agents'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  Bot,
  Search,
  Code2,
  BarChart3,
  Sparkles,
  Network,
  CheckCircle2,
  Clock,
  Zap,
  MessageSquare,
  ListTodo,
  Thermometer,
  Calendar,
  Activity,
  Target,
  Gauge,
  Layers,
  Info,
  X,
  ArrowRight,
  Cpu,
} from 'lucide-react'
import {
  RadarChart,
  Radar,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  BarChart,
  Bar,
  Cell,
  XAxis,
  YAxis,
  ResponsiveContainer,
  Tooltip as RTooltip,
  Legend,
  LabelList,
} from 'recharts'

// ---------- 类型定义 ----------
interface Agent {
  id: string
  name: string
  description: string
  type: string
  systemPrompt: string
  model: string
  temperature: number
  status: string
  capabilities: string
  tags: string
  /** 无运行记录时为 null（后端不再下发写死的 95.0） */
  successRate: number | null
  totalRuns: number
  createdAt: string
  updatedAt: string
  _count?: { tasks: number; conversations: number }
}

interface AgentStats {
  totalRuns: number
  successRuns: number
  failedRuns: number
  successRate: number
  totalTokens: number
  avgDuration: number
  avgTokens: number
  daily: Array<{ date: string; runs: number; success: number; failed: number; tokens: number; avgDuration: number }>
  conversations: Array<{ id: string; title: string; _count?: { messages: number } }>
  tasks: Array<{ id: string; title: string; status: string }>
}

// ---------- 常量 ----------
const MAX_SELECT = 4
const MIN_SELECT = 2

// 智能体在对比中的固定配色（最多 4 个）
const COMPARE_COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)']

// 类型图标映射
const TYPE_ICON_MAP: Record<string, typeof Bot> = {
  Bot,
  Search,
  Code2,
  BarChart3,
  Sparkles,
  Network,
}

const STATUS_LABEL: Record<string, string> = {
  active: '运行中',
  paused: '已暂停',
  training: '训练中',
}

const tooltipStyle = {
  background: 'var(--card)',
  border: '1px solid var(--border)',
  borderRadius: 8,
  fontSize: 12,
}

// ---------- 工具函数 ----------
// 相对时间格式化
function formatRelativeTime(dateStr: string): string {
  const now = Date.now()
  const t = new Date(dateStr).getTime()
  const diff = now - t
  if (diff < 0) return '刚刚'
  const sec = Math.floor(diff / 1000)
  if (sec < 60) return `${sec} 秒前`
  const min = Math.floor(sec / 60)
  if (min < 60) return `${min} 分钟前`
  const hr = Math.floor(min / 60)
  if (hr < 24) return `${hr} 小时前`
  const day = Math.floor(hr / 24)
  if (day < 30) return `${day} 天前`
  const mon = Math.floor(day / 30)
  if (mon < 12) return `${mon} 个月前`
  return `${Math.floor(mon / 12)} 年前`
}

// 数字格式化（K/M）
function fmtNum(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M'
  if (n >= 1_000) return (n / 1_000).toFixed(1) + 'K'
  return String(n)
}

// 状态点
function StatusDot({ status }: { status: string }) {
  if (status === 'active') return <span className="h-2 w-2 rounded-full bg-emerald-500 pulse-ring" />
  if (status === 'paused') return <span className="h-2 w-2 rounded-full bg-amber-500" />
  if (status === 'training') return <span className="h-2 w-2 rounded-full bg-cyan-500 animate-pulse" />
  return <span className="h-2 w-2 rounded-full bg-muted-foreground" />
}

// 成功率对应颜色
function successColor(rate: number): string {
  if (rate >= 90) return 'text-emerald-600 dark:text-emerald-400'
  if (rate >= 70) return 'text-amber-600 dark:text-amber-400'
  return 'text-rose-600 dark:text-rose-400'
}
function successBarClass(rate: number): string {
  if (rate >= 90) return '[&>div]:bg-emerald-500'
  if (rate >= 70) return '[&>div]:bg-amber-500'
  return '[&>div]:bg-rose-500'
}

// ---------- 雷达图维度计算 ----------
interface RadarDim {
  name: string
  fullMark: number
}
const RADAR_DIMENSIONS: RadarDim[] = [
  { name: '运行量', fullMark: 100 },
  { name: '成功率', fullMark: 100 },
  { name: '效率', fullMark: 100 },
  { name: '响应速度', fullMark: 100 },
  { name: '活跃度', fullMark: 100 },
  { name: '任务量', fullMark: 100 },
]

// 根据归一化算法计算每个智能体的 6 维分数
function computeRadarScores(
  stats: AgentStats,
  convCount: number,
  taskCount: number,
  maxRuns: number,
  maxConv: number,
  maxTask: number
): Record<string, number> {
  const runScore = Math.min(100, (stats.totalRuns / Math.max(1, maxRuns)) * 100)
  const successScore = stats.successRate
  const efficiencyScore = Math.max(0, 100 - stats.avgTokens / 20)
  const speedScore = Math.max(0, 100 - stats.avgDuration / 50)
  const activityScore = Math.min(100, (convCount / Math.max(1, maxConv)) * 100)
  const taskScore = Math.min(100, (taskCount / Math.max(1, maxTask)) * 100)
  return {
    运行量: Math.round(runScore),
    成功率: Math.round(successScore),
    效率: Math.round(efficiencyScore),
    响应速度: Math.round(speedScore),
    活跃度: Math.round(activityScore),
    任务量: Math.round(taskScore),
  }
}

// ====================================================
// 主视图
// ====================================================
export function CompareView() {
  const { setView, setSelectedAgentId, setDetailAgentId } = useAppStore()

  const [agents, setAgents] = useState<Agent[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [statsCache, setStatsCache] = useState<Record<string, AgentStats>>({})
  const [statsLoading, setStatsLoading] = useState(false)

  // 加载智能体列表
  const loadAgents = useCallback(async () => {
    setLoading(true)
    try {
      const res = await api<{ agents: Agent[] }>('/api/agents')
      setAgents(res.agents)
    } catch (e) {
      toast.error('加载智能体失败', { description: (e as Error).message })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadAgents()
  }, [loadAgents])

  // 选中/取消选中
  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id)
      if (prev.length >= MAX_SELECT) {
        toast.warning(`最多只能选择 ${MAX_SELECT} 个智能体进行对比`)
        return prev
      }
      return [...prev, id]
    })
  }

  const clearSelection = () => setSelectedIds([])

  // 过滤智能体（搜索）
  const filteredAgents = useMemo(() => {
    if (!search.trim()) return agents
    const q = search.trim().toLowerCase()
    return agents.filter(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        a.description.toLowerCase().includes(q) ||
        a.type.toLowerCase().includes(q) ||
        a.capabilities.toLowerCase().includes(q) ||
        a.tags.toLowerCase().includes(q)
    )
  }, [agents, search])

  // 选中的智能体（按选中顺序排列）
  const selectedAgents = useMemo(
    () => selectedIds.map((id) => agents.find((a) => a.id === id)).filter(Boolean) as Agent[],
    [selectedIds, agents]
  )

  // 并发获取选中智能体的详细统计（缓存避免重复请求）
  useEffect(() => {
    if (selectedIds.length === 0) {
      setStatsCache({})
      return
    }
    const missing = selectedIds.filter((id) => !statsCache[id])
    if (missing.length === 0) return

    let cancelled = false
    setStatsLoading(true)
    Promise.all(
      missing.map(async (id) => {
        try {
          const res = await api<{ stats: AgentStats }>(`/api/agents/${id}/stats`)
          return [id, res.stats] as const
        } catch {
          return null
        }
      })
    )
      .then((results) => {
        if (cancelled) return
        const next: Record<string, AgentStats> = { ...statsCache }
        for (const r of results) {
          if (r) next[r[0]] = r[1]
        }
        // 仅保留当前选中范围内的缓存，避免内存增长
        const cleaned: Record<string, AgentStats> = {}
        for (const id of selectedIds) {
          if (next[id]) cleaned[id] = next[id]
        }
        setStatsCache(cleaned)
      })
      .catch((e) => {
        if (!cancelled) toast.error('加载对比数据失败', { description: (e as Error).message })
      })
      .finally(() => {
        if (!cancelled) setStatsLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [selectedIds])

  // 雷达图归一化所需的最大值
  const radarMaxes = useMemo(() => {
    let maxRuns = 1
    let maxConv = 1
    let maxTask = 1
    for (const a of selectedAgents) {
      const s = statsCache[a.id]
      if (s) maxRuns = Math.max(maxRuns, s.totalRuns)
      const conv = a._count?.conversations ?? 0
      const task = a._count?.tasks ?? 0
      maxConv = Math.max(maxConv, conv)
      maxTask = Math.max(maxTask, task)
    }
    return { maxRuns, maxConv, maxTask }
  }, [selectedAgents, statsCache])

  // 雷达图数据
  const radarData = useMemo(() => {
    return RADAR_DIMENSIONS.map((dim) => {
      const row: Record<string, number | string> = { dim: dim.name }
      selectedAgents.forEach((a) => {
        const s = statsCache[a.id]
        if (!s) {
          row[a.name] = 0
          return
        }
        const scores = computeRadarScores(
          s,
          a._count?.conversations ?? 0,
          a._count?.tasks ?? 0,
          radarMaxes.maxRuns,
          radarMaxes.maxConv,
          radarMaxes.maxTask
        )
        row[a.name] = scores[dim.name]
      })
      return row
    })
  }, [selectedAgents, statsCache, radarMaxes])

  // 配置对比表 — 计算每行"最佳值"高亮
  const configRows = useMemo(() => {
    if (selectedAgents.length < 2) return []
    // 每行返回 { label, cells: [{agentId, value, isBest}] }
    const rows: Array<{
      label: string
      icon: typeof Bot
      cells: Array<{ agentId: string; value: string; isBest: boolean }>
      bestHint?: string
    }> = []

    // 模型
    rows.push({
      label: '模型',
      icon: Cpu,
      cells: selectedAgents.map((a) => ({ agentId: a.id, value: a.model, isBest: false })),
    })

    // 温度
    rows.push({
      label: '温度',
      icon: Thermometer,
      cells: selectedAgents.map((a) => ({
        agentId: a.id,
        value: a.temperature.toFixed(2),
        isBest: false,
      })),
    })

    // 类型
    rows.push({
      label: '类型',
      icon: Layers,
      cells: selectedAgents.map((a) => ({
        agentId: a.id,
        value: getAgentTypeInfo(a.type).label,
        isBest: false,
      })),
    })

    // 状态
    rows.push({
      label: '状态',
      icon: Activity,
      cells: selectedAgents.map((a) => ({
        agentId: a.id,
        value: STATUS_LABEL[a.status] ?? a.status,
        isBest: false,
      })),
    })

    // 成功率（最高为最佳）
    {
      const known = selectedAgents.map((a) => a.successRate).filter((v): v is number => v !== null)
      const max = known.length > 0 ? Math.max(...known) : null
      rows.push({
        label: '成功率',
        icon: Target,
        bestHint: '最高为佳',
        cells: selectedAgents.map((a) => ({
          agentId: a.id,
          value: a.successRate === null ? '暂无' : `${a.successRate.toFixed(1)}%`,
          isBest: a.successRate !== null && a.successRate === max,
        })),
      })
    }

    // 总运行次数（最高为最佳）
    {
      const max = Math.max(...selectedAgents.map((a) => a.totalRuns))
      rows.push({
        label: '运行次数',
        icon: Activity,
        bestHint: '最高为佳',
        cells: selectedAgents.map((a) => ({
          agentId: a.id,
          value: fmtNum(a.totalRuns),
          isBest: a.totalRuns === max,
        })),
      })
    }

    // 能力数
    rows.push({
      label: '能力数',
      icon: Gauge,
      cells: selectedAgents.map((a) => ({
        agentId: a.id,
        value: String(
          a.capabilities.split(',').map((s) => s.trim()).filter(Boolean).length
        ),
        isBest: false,
      })),
    })

    // 标签数
    rows.push({
      label: '标签数',
      icon: Layers,
      cells: selectedAgents.map((a) => ({
        agentId: a.id,
        value: String(a.tags.split(',').map((s) => s.trim()).filter(Boolean).length),
        isBest: false,
      })),
    })

    // 创建时间（最早为最佳 — 部署成熟度）
    {
      const minT = Math.min(...selectedAgents.map((a) => new Date(a.createdAt).getTime()))
      rows.push({
        label: '创建时间',
        icon: Calendar,
        bestHint: '最早为佳',
        cells: selectedAgents.map((a) => ({
          agentId: a.id,
          value: formatRelativeTime(a.createdAt),
          isBest: new Date(a.createdAt).getTime() === minT,
        })),
      })
    }

    return rows
  }, [selectedAgents])

  // 成功率柱状图数据
  const barData = useMemo(
    () =>
      selectedAgents.map((a, i) => ({
        name: a.name,
        successRate: a.successRate === null ? 0 : Number(a.successRate.toFixed(1)),
        color: COMPARE_COLORS[i % COMPARE_COLORS.length],
      })),
    [selectedAgents]
  )

  const showCompare = selectedAgents.length >= MIN_SELECT

  // ====================================================
  // 渲染：加载状态
  // ====================================================
  if (loading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-24 rounded-2xl" />
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-28 rounded-xl" />
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* 顶部标题区 */}
      <div className="relative overflow-hidden rounded-2xl border border-border bg-gradient-to-br from-emerald-500/10 via-teal-500/5 to-transparent p-6">
        <div className="bg-grid absolute inset-0 opacity-40" />
        <div className="relative flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 flex-wrap">
              <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-0">
                <Layers className="h-3 w-3 mr-1" />
                横向对比
              </Badge>
              <Badge variant="outline" className="font-normal">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 mr-1.5 pulse-ring" />
                最多 {MAX_SELECT} 个智能体
              </Badge>
            </div>
            <h2 className="text-2xl font-bold tracking-tight">
              智能体 <span className="text-gradient">对比</span>
            </h2>
            <p className="text-sm text-muted-foreground max-w-xl">
              并排对比多个智能体的配置、性能与能力维度，识别各类型智能体的差异化优势，辅助选型与调优决策。
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="rounded-lg border border-border bg-card/60 px-3 py-2 text-center">
              <div className="text-[10px] text-muted-foreground">已选</div>
              <div className="text-lg font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                {selectedIds.length}
                <span className="text-xs text-muted-foreground">/{MAX_SELECT}</span>
              </div>
            </div>
            {selectedIds.length > 0 && (
              <Button variant="outline" size="sm" onClick={clearSelection}>
                <X className="h-3.5 w-3.5 mr-1" />
                清空选择
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* 智能体选择器 */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-sm font-semibold flex items-center gap-1.5">
                <Bot className="h-4 w-4 text-emerald-500" />
                选择对比对象
              </CardTitle>
              <CardDescription className="text-xs mt-1">
                点击卡片选中或取消，至少选择 {MIN_SELECT} 个、最多 {MAX_SELECT} 个智能体进行对比
              </CardDescription>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜索名称、能力、标签..."
                className="pl-8 h-9 text-sm"
              />
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {agents.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-muted/60 mb-3">
                <Bot className="h-6 w-6 text-muted-foreground" />
              </div>
              <p className="text-sm font-medium">暂无智能体</p>
              <p className="text-xs text-muted-foreground mt-1">请先在「智能体管理」中创建</p>
              <Button
                variant="outline"
                size="sm"
                className="mt-3"
                onClick={() => setView('agents')}
              >
                去创建
                <ArrowRight className="h-3.5 w-3.5 ml-1" />
              </Button>
            </div>
          ) : filteredAgents.length === 0 ? (
            <div className="py-8 text-center text-sm text-muted-foreground">
              <Search className="h-5 w-5 mx-auto mb-2 opacity-50" />
              没有匹配的智能体
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
              {filteredAgents.map((a) => {
                const info = getAgentTypeInfo(a.type)
                const Icon = TYPE_ICON_MAP[info.icon] ?? Bot
                const selected = selectedIds.includes(a.id)
                const selIdx = selectedIds.indexOf(a.id)
                return (
                  <button
                    key={a.id}
                    onClick={() => toggleSelect(a.id)}
                    className={cn(
                      'group relative flex items-center gap-3 rounded-xl border p-3 text-left transition-all',
                      selected
                        ? 'border-emerald-500 bg-emerald-500/5 ring-1 ring-emerald-500/30'
                        : 'border-border bg-card/50 hover:border-emerald-500/40 hover:bg-accent/40'
                    )}
                  >
                    {/* 选中标记 */}
                    {selected && (
                      <div className="absolute right-2 top-2 flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500 text-white shadow-sm">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      </div>
                    )}
                    {selected && selIdx >= 0 && (
                      <div
                        className="absolute left-2 top-2 flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold text-white shadow-sm"
                        style={{ background: COMPARE_COLORS[selIdx % COMPARE_COLORS.length] }}
                      >
                        {selIdx + 1}
                      </div>
                    )}
                    <div
                      className={cn(
                        'flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br text-white shadow-sm',
                        info.gradient
                      )}
                    >
                      <Icon className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1 pr-6">
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-medium truncate">{a.name}</span>
                        <StatusDot status={a.status} />
                      </div>
                      <div className="flex items-center gap-1.5 mt-0.5">
                        <Badge variant="outline" className="h-4 text-[10px] px-1.5 font-normal">
                          {info.label}
                        </Badge>
                        <span className="text-[11px] text-muted-foreground">
                          {fmtNum(a.totalRuns)} 次运行
                        </span>
                      </div>
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* 未达最少选择数 — 友好提示 */}
      {!showCompare && agents.length > 0 && (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16 text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500/10 mb-4">
              <Info className="h-7 w-7 text-emerald-500" />
            </div>
            <p className="text-base font-medium">请至少选择 {MIN_SELECT} 个智能体进行对比</p>
            <p className="text-sm text-muted-foreground mt-1.5 max-w-md">
              当前已选 {selectedIds.length} 个，再选择 {MIN_SELECT - selectedIds.length} 个即可开启横向对比视图。
            </p>
          </CardContent>
        </Card>
      )}

      {/* 对比内容 */}
      {showCompare && (
        <>
          {/* 1. 对比卡片并排 */}
          <div>
            <div className="flex items-center gap-2 mb-3">
              <h3 className="text-sm font-semibold flex items-center gap-1.5">
                <Layers className="h-4 w-4 text-emerald-500" />
                概览对比
              </h3>
              <Badge variant="outline" className="text-[10px] font-normal">
                {selectedAgents.length} 个智能体
              </Badge>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
              {selectedAgents.map((a, i) => {
                const info = getAgentTypeInfo(a.type)
                const Icon = TYPE_ICON_MAP[info.icon] ?? Bot
                const stats = statsCache[a.id]
                const accentColor = COMPARE_COLORS[i % COMPARE_COLORS.length]
                const caps = a.capabilities.split(',').map((s) => s.trim()).filter(Boolean)
                return (
                  <Card key={a.id} className="relative overflow-hidden flex flex-col">
                    {/* 顶部渐变色条 */}
                    <div className={cn('h-1.5 bg-gradient-to-r', info.gradient)} />
                    <CardContent className="p-4 pt-4 flex-1 flex flex-col gap-3">
                      {/* 头像 + 名称 + 类型 */}
                      <div className="flex items-start gap-3">
                        <div
                          className={cn(
                            'flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-sm',
                            info.gradient
                          )}
                        >
                          <Icon className="h-6 w-6" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="text-sm font-semibold truncate">{a.name}</span>
                            <StatusDot status={a.status} />
                          </div>
                          <Badge
                            variant="outline"
                            className="mt-1 h-5 text-[10px] px-1.5 font-normal"
                            style={{ borderColor: `${accentColor}55`, color: accentColor }}
                          >
                            {info.label}
                          </Badge>
                        </div>
                      </div>

                      {/* 描述 */}
                      <p className="text-xs text-muted-foreground line-clamp-2 min-h-[2rem]">
                        {a.description || '暂无描述'}
                      </p>

                      {/* 关键指标 */}
                      {statsLoading && !stats ? (
                        <div className="space-y-2">
                          {Array.from({ length: 6 }).map((_, idx) => (
                            <Skeleton key={idx} className="h-6 w-full rounded" />
                          ))}
                        </div>
                      ) : stats ? (
                        <div className="space-y-1.5 rounded-lg border border-border bg-muted/30 p-3">
                          <MetricRow
                            icon={Activity}
                            label="总运行次数"
                            value={fmtNum(stats.totalRuns)}
                          />
                          <div className="space-y-1">
                            <MetricRow
                              icon={CheckCircle2}
                              label="成功率"
                              value={
                                <span className={successColor(stats.successRate)}>
                                  {stats.successRate.toFixed(1)}%
                                </span>
                              }
                            />
                            <Progress
                              value={stats.successRate}
                              className={cn('h-1.5', successBarClass(stats.successRate))}
                            />
                          </div>
                          <MetricRow
                            icon={Clock}
                            label="平均耗时"
                            value={`${stats.avgDuration}ms`}
                          />
                          <MetricRow
                            icon={Zap}
                            label="总 Token"
                            value={fmtNum(stats.totalTokens)}
                          />
                          <MetricRow
                            icon={Zap}
                            label="平均 Token/次"
                            value={fmtNum(stats.avgTokens)}
                          />
                          <MetricRow
                            icon={MessageSquare}
                            label="活跃会话"
                            value={String(a._count?.conversations ?? 0)}
                          />
                          <MetricRow
                            icon={ListTodo}
                            label="关联任务"
                            value={String(a._count?.tasks ?? 0)}
                          />
                          <MetricRow
                            icon={Thermometer}
                            label="温度"
                            value={a.temperature.toFixed(2)}
                          />
                          <MetricRow
                            icon={Calendar}
                            label="创建时间"
                            value={formatRelativeTime(a.createdAt)}
                          />
                        </div>
                      ) : (
                        <div className="rounded-lg border border-dashed border-border p-3 text-center text-xs text-muted-foreground">
                          数据加载失败
                        </div>
                      )}

                      {/* 能力标签 */}
                      {caps.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {caps.slice(0, 4).map((c) => (
                            <Badge
                              key={c}
                              variant="secondary"
                              className="text-[10px] h-5 px-1.5 font-normal"
                            >
                              {c}
                            </Badge>
                          ))}
                          {caps.length > 4 && (
                            <Badge
                              variant="outline"
                              className="text-[10px] h-5 px-1.5 font-normal"
                            >
                              +{caps.length - 4}
                            </Badge>
                          )}
                        </div>
                      )}

                      {/* 操作按钮 */}
                      <div className="mt-auto flex gap-2 pt-1">
                        <Button
                          size="sm"
                          variant="outline"
                          className="flex-1 h-8"
                          onClick={() => {
                            setSelectedAgentId(a.id)
                            setView('chat')
                          }}
                        >
                          <MessageSquare className="h-3.5 w-3.5 mr-1" />
                          对话
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="flex-1 h-8"
                          onClick={() => setDetailAgentId(a.id)}
                        >
                          <Info className="h-3.5 w-3.5 mr-1" />
                          详情
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                )
              })}
            </div>
          </div>

          {/* 2. 能力雷达图对比 */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold flex items-center gap-1.5">
                <Target className="h-4 w-4 text-emerald-500" />
                能力雷达图对比
              </CardTitle>
              <CardDescription className="text-xs">
                6 维能力归一化到 0-100 分：运行量、成功率、效率(Token/次越低越高)、响应速度(耗时越低越高)、活跃度、任务量
              </CardDescription>
            </CardHeader>
            <CardContent>
              {statsLoading && selectedAgents.some((a) => !statsCache[a.id]) ? (
                <Skeleton className="h-72 w-full rounded-lg" />
              ) : (
                <ResponsiveContainer width="100%" height={320}>
                  <RadarChart data={radarData} outerRadius={110}>
                    <PolarGrid stroke="var(--border)" />
                    <PolarAngleAxis
                      dataKey="dim"
                      tick={{ fontSize: 12, fill: 'var(--muted-foreground)' }}
                    />
                    <PolarRadiusAxis
                      angle={90}
                      domain={[0, 100]}
                      tick={{ fontSize: 10, fill: 'var(--muted-foreground)' }}
                      tickCount={5}
                    />
                    {selectedAgents.map((a, i) => (
                      <Radar
                        key={a.id}
                        name={a.name}
                        dataKey={a.name}
                        stroke={COMPARE_COLORS[i % COMPARE_COLORS.length]}
                        fill={COMPARE_COLORS[i % COMPARE_COLORS.length]}
                        fillOpacity={0.15}
                        strokeWidth={2}
                      />
                    ))}
                    <RTooltip contentStyle={tooltipStyle} />
                    <Legend
                      wrapperStyle={{ fontSize: 12 }}
                      iconType="circle"
                      iconSize={8}
                    />
                  </RadarChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>

          {/* 3. 配置对比表 */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold flex items-center gap-1.5">
                <Layers className="h-4 w-4 text-emerald-500" />
                配置对比表
              </CardTitle>
              <CardDescription className="text-xs">
                各智能体配置项并排展示，行内「最佳」值以 emerald 高亮
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-32 text-xs text-muted-foreground">配置项</TableHead>
                    {selectedAgents.map((a, i) => (
                      <TableHead key={a.id} className="text-xs">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ background: COMPARE_COLORS[i % COMPARE_COLORS.length] }}
                          />
                          <span className="font-medium">{a.name}</span>
                        </div>
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {configRows.map((row) => {
                    const RowIcon = row.icon
                    return (
                      <TableRow key={row.label}>
                        <TableHead className="text-xs text-muted-foreground">
                          <div className="flex items-center gap-1.5">
                            <RowIcon className="h-3.5 w-3.5" />
                            {row.label}
                          </div>
                          {row.bestHint && (
                            <div className="text-[10px] text-muted-foreground/70 mt-0.5">
                              ({row.bestHint})
                            </div>
                          )}
                        </TableHead>
                        {row.cells.map((c) => (
                          <TableCell
                            key={c.agentId}
                            className={cn(
                              'text-xs',
                              c.isBest &&
                                'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-semibold'
                            )}
                          >
                            {c.isBest && (
                              <CheckCircle2 className="inline h-3 w-3 mr-1 -mt-0.5" />
                            )}
                            {c.value}
                          </TableCell>
                        ))}
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          {/* 4. 成功率对比柱状图 */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold flex items-center gap-1.5">
                <BarChart3 className="h-4 w-4 text-emerald-500" />
                成功率对比
              </CardTitle>
              <CardDescription className="text-xs">
                横向柱状图展示各智能体的成功率，emerald 渐变填充
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ResponsiveContainer width="100%" height={Math.max(120, selectedAgents.length * 56)}>
                <BarChart
                  data={barData}
                  layout="vertical"
                  margin={{ top: 8, right: 40, bottom: 8, left: 8 }}
                >
                  <defs>
                    <linearGradient id="gradSuccess" x1="0" y1="0" x2="1" y2="0">
                      <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.5} />
                      <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={1} />
                    </linearGradient>
                  </defs>
                  <XAxis
                    type="number"
                    domain={[0, 100]}
                    tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
                    tickLine={false}
                    axisLine={false}
                    unit="%"
                  />
                  <YAxis
                    type="category"
                    dataKey="name"
                    tick={{ fontSize: 12, fill: 'var(--foreground)' }}
                    tickLine={false}
                    axisLine={false}
                    width={90}
                  />
                  <RTooltip contentStyle={tooltipStyle} cursor={{ fill: 'var(--accent)', opacity: 0.3 }} />
                  <Bar dataKey="successRate" radius={[0, 6, 6, 0]} barSize={24}>
                    {barData.map((d, i) => (
                      <Cell
                        key={d.name}
                        fill={i === 0 ? 'url(#gradSuccess)' : d.color}
                        fillOpacity={i === 0 ? 1 : 0.85}
                      />
                    ))}
                    <LabelList
                      dataKey="successRate"
                      position="right"
                      formatter={(v: number) => `${v}%`}
                      style={{ fontSize: 11, fill: 'var(--foreground)', fontWeight: 600 }}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
              <div className="flex items-center gap-2 mt-2 text-[11px] text-muted-foreground">
                <Info className="h-3 w-3" />
                数值标签展示当前成功率（0-100%）
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}

// ---------- 子组件：指标行 ----------
function MetricRow({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Bot
  label: string
  value: React.ReactNode
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <Icon className="h-3 w-3" />
        {label}
      </div>
      <span className="text-xs font-medium tabular-nums truncate">{value}</span>
    </div>
  )
}
