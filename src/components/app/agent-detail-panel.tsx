'use client'

// 智能体详情侧滑面板：从右侧滑入，展示智能体运行统计、配置、近期会话与任务
// 由 store.detailAgentId 控制开关，非 null 时打开

import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useAppStore } from '@/lib/store'
import { getAgentTypeInfo } from '@/lib/agents'
import { getMemoryUtility } from '@/lib/memory-learning'
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
} from '@/components/ui/collapsible'
import {
  Bot,
  Search,
  Code2,
  BarChart3,
  Sparkles,
  Network,
  Crown,
  Activity,
  CheckCircle2,
  Clock,
  Zap,
  MessageSquare,
  ChevronRight,
  ChevronDown,
  Cpu,
  Calendar,
  BarChart2,
  RefreshCw,
  AlertCircle,
  ListTodo,
  History,
  RotateCcw,
  type LucideIcon,
} from 'lucide-react'
import {
  Area,
  AreaChart,
  ResponsiveContainer,
  Tooltip as RTooltip,
  XAxis,
  YAxis,
} from 'recharts'

// 类型图标映射（与 agents-view 保持一致）
const TYPE_ICON_MAP: Record<string, LucideIcon> = {
  Bot,
  Search,
  Code2,
  BarChart3,
  Sparkles,
  Network,
  Crown,
}

// ---------- 类型定义 ----------
interface AgentInfo {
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
  successRate: number
  totalRuns: number
  createdAt: string
}

interface DailyStat {
  date: string
  runs: number
  success: number
  failed: number
  tokens: number
  avgDuration: number
}

interface ConversationBrief {
  id: string
  title: string
  updatedAt: string
  _count: { messages: number }
}

interface TaskBrief {
  id: string
  title: string
  status: string
  priority: string
  progress: number
  createdAt: string
}

interface AgentVersion {
  id: string
  version: number
  name: string
  description: string
  model: string
  temperature: number
  capabilities: string
  tags: string
  note: string
  createdAt: string
}

interface AgentStats {
  totalRuns: number
  successRuns: number
  failedRuns: number
  successRate: number
  totalTokens: number
  avgDuration: number
  avgTokens: number
  daily: DailyStat[]
  conversations: ConversationBrief[]
  tasks: TaskBrief[]
}

// ---------- 工具函数 ----------
// 相对时间格式化
function formatRelativeTime(dateStr: string | Date): string {
  const d = typeof dateStr === 'string' ? new Date(dateStr) : dateStr
  const now = Date.now()
  const diff = now - d.getTime()
  if (diff < 0) return '刚刚'
  const sec = Math.floor(diff / 1000)
  if (sec < 60) return '刚刚'
  const min = Math.floor(sec / 60)
  if (min < 60) return `${min} 分钟前`
  const hour = Math.floor(min / 60)
  if (hour < 24) return `${hour} 小时前`
  const day = Math.floor(hour / 24)
  if (day < 7) return `${day} 天前`
  return `${d.getMonth() + 1}/${d.getDate()}`
}

// 耗时格式化：<1s 显示 ms，否则显示秒
function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`
  const s = ms / 1000
  if (s < 60) return `${s.toFixed(1)}s`
  const m = Math.floor(s / 60)
  const rest = Math.round(s % 60)
  return `${m}m${rest}s`
}

// Token 数格式化：<1K 显示原值，<1M 显示 K
function formatTokens(n: number): string {
  if (n < 1000) return String(n)
  if (n < 1000000) return `${(n / 1000).toFixed(1)}K`
  return `${(n / 1000000).toFixed(2)}M`
}

// ---------- 状态颜色映射 ----------
const STATUS_META: Record<string, { label: string; dot: string; text: string }> = {
  active: { label: '运行中', dot: 'bg-emerald-500 pulse-ring', text: 'text-emerald-600 dark:text-emerald-400' },
  paused: { label: '已暂停', dot: 'bg-amber-500', text: 'text-amber-600 dark:text-amber-400' },
  training: { label: '训练中', dot: 'bg-cyan-500 pulse-ring', text: 'text-cyan-600 dark:text-cyan-400' },
}

const TASK_STATUS_META: Record<string, { label: string; cls: string }> = {
  pending: { label: '待处理', cls: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/20' },
  in_progress: { label: '进行中', cls: 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 border-cyan-500/20' },
  completed: { label: '已完成', cls: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/20' },
  failed: { label: '已失败', cls: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/20' },
}

const PRIORITY_META: Record<string, { label: string; cls: string }> = {
  low: { label: '低', cls: 'bg-muted text-muted-foreground border-border' },
  medium: { label: '中', cls: 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 border-cyan-500/20' },
  high: { label: '高', cls: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/20' },
  urgent: { label: '紧急', cls: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/20' },
}

// ---------- 主组件 ----------
export function AgentDetailPanel() {
  const {
    detailAgentId,
    setDetailAgentId,
    setView,
    setSelectedConversationId,
    setSelectedAgentId,
  } = useAppStore()
  const open = detailAgentId !== null

  const [agent, setAgent] = useState<AgentInfo | null>(null)
  const [stats, setStats] = useState<AgentStats | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [retryKey, setRetryKey] = useState(0)
  const [promptOpen, setPromptOpen] = useState(false)
  const [versions, setVersions] = useState<AgentVersion[]>([])
  const [versionsOpen, setVersionsOpen] = useState(false)
  const [rollingBack, setRollingBack] = useState<string | null>(null)
  const [runtimeStats, setRuntimeStats] = useState<{
    totalMemories: number; shortTermMemories: number; longTermMemories: number;
    preferences: number; avgImportance: number; totalDreams: number; lastDreamAt: string | null;
  } | null>(null)
  const [memoriesOpen, setMemoriesOpen] = useState(false)
  const [dreaming, setDreaming] = useState(false)

  // 并发拉取详情 + 统计
  const fetchData = useCallback(async (id: string) => {
    setLoading(true)
    setError(null)
    setPromptOpen(false)
    setVersionsOpen(false)
    setMemoriesOpen(false)
    try {
      const [agentRes, statsRes, versionsRes, rtStatsRes] = await Promise.all([
        api<{ agent: AgentInfo }>(`/api/agents/${id}`),
        api<{ stats: AgentStats }>(`/api/agents/${id}/stats`),
        api<{ versions: AgentVersion[] }>(`/api/agents/${id}/versions`).catch(() => ({ versions: [] })),
        api<{ stats: { totalMemories: number; shortTermMemories: number; longTermMemories: number; preferences: number; avgImportance: number; totalDreams: number; lastDreamAt: string | null } }>(`/api/agents/${id}/runtime-stats`).catch(() => null),
      ])
      setAgent(agentRes.agent)
      setStats(statsRes.stats)
      setVersions(versionsRes.versions)
      setRuntimeStats(rtStatsRes?.stats || null)
    } catch (e) {
      setAgent(null)
      setStats(null)
      setVersions([])
      setError(e instanceof Error ? e.message : '加载失败')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!detailAgentId) return
    fetchData(detailAgentId)
  }, [detailAgentId, retryKey, fetchData])

  const handleOpenChange = (o: boolean) => {
    if (!o) setDetailAgentId(null)
  }
  const handleRetry = () => setRetryKey((k) => k + 1)

  // 跳转：开始对话（设置当前智能体 + 清空会话 + 关闭面板 + 切换视图）
  const handleStartConversation = () => {
    if (!detailAgentId) return
    setSelectedAgentId(detailAgentId)
    setSelectedConversationId(null)
    setDetailAgentId(null)
    setView('chat')
  }

  // 跳转：查看分析
  const handleViewAnalytics = () => {
    setDetailAgentId(null)
    setView('analytics')
  }

  // 点击会话：跳转 chat 并选中该会话
  const handleConversationClick = (convId: string) => {
    if (!detailAgentId) return
    setSelectedAgentId(detailAgentId)
    setSelectedConversationId(convId)
    setDetailAgentId(null)
    setView('chat')
  }

  // 点击任务：跳转 tasks 视图
  const handleTaskClick = () => {
    setDetailAgentId(null)
    setView('tasks')
  }

  // 回滚到指定版本
  const handleRollback = async (versionId: string, versionNum: number) => {
    if (!detailAgentId) return
    if (!confirm(`确认回滚到 v${versionNum}？当前配置将被保存为新快照，便于再次恢复。`)) return
    setRollingBack(versionId)
    try {
      const res = await api<{ agent: AgentInfo; newSnapshotVersion: number }>(`/api/agents/${detailAgentId}/rollback`, {
        method: 'POST',
        body: JSON.stringify({ versionId }),
      })
      setAgent(res.agent)
      // 重新加载版本列表
      const versionsRes = await api<{ versions: AgentVersion[] }>(`/api/agents/${detailAgentId}/versions`)
      setVersions(versionsRes.versions)
      toast.success(`已回滚到 v${versionNum}`, { description: `当前配置已保存为 v${res.newSnapshotVersion} 快照` })
    } catch (e) {
      toast.error('回滚失败', { description: (e as Error).message })
    } finally {
      setRollingBack(null)
    }
  }

  // 触发做梦
  const handleDream = async () => {
    if (!detailAgentId) return
    setDreaming(true)
    try {
      const res = await api<{ dream: { summary: string; newMemories: number; consolidated: number; forgotten: number }; insights: string[] }>(`/api/agents/${detailAgentId}/dreams`, {
        method: 'POST',
        body: JSON.stringify({ type: 'consolidation' }),
      })
      toast.success('做梦完成', {
        description: res.dream.summary || `整理 ${res.dream.consolidated} 条，生成 ${res.dream.newMemories} 条洞察`,
      })
      // 刷新统计
      const rtStatsRes = await api<{ stats: { totalMemories: number; shortTermMemories: number; longTermMemories: number; preferences: number; avgImportance: number; totalDreams: number; lastDreamAt: string | null } }>(`/api/agents/${detailAgentId}/runtime-stats`)
      setRuntimeStats(rtStatsRes.stats)
    } catch (e) {
      toast.error('做梦失败', { description: (e as Error).message })
    } finally {
      setDreaming(false)
    }
  }

  // 清空记忆
  const handleClearMemories = async () => {
    if (!detailAgentId) return
    if (!confirm('确认清空该智能体的所有记忆？此操作不可恢复。')) return
    try {
      await api(`/api/agents/${detailAgentId}/memories?clearAll=true`, { method: 'DELETE' })
      toast.success('已清空所有记忆')
      setRuntimeStats((prev) => prev ? { ...prev, totalMemories: 0, shortTermMemories: 0, longTermMemories: 0, preferences: 0 } : null)
    } catch (e) {
      toast.error('清空失败', { description: (e as Error).message })
    }
  }

  const info = agent ? getAgentTypeInfo(agent.type) : null
  const Icon: LucideIcon = info ? (TYPE_ICON_MAP[info.icon] ?? Bot) : Bot
  const statusMeta = agent ? (STATUS_META[agent.status] ?? STATUS_META.active) : STATUS_META.active

  // 显示骨架的条件：正在加载 或 无数据且无错误
  const showSkeleton = loading || (!agent && !error)

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-xl p-0 gap-0 flex flex-col"
      >
        {/* 无障碍标题（始终渲染，sr-only） */}
        <SheetHeader className="p-0 space-y-0">
          <SheetTitle className="sr-only">
            {agent ? `智能体详情：${agent.name}` : '智能体详情'}
          </SheetTitle>
          <SheetDescription className="sr-only">
            查看智能体的运行统计、配置信息、近期会话与任务
          </SheetDescription>

          {/* 头部：渐变头像 + 名称 + 状态 + 描述 + 标签 */}
          {showSkeleton ? (
            <div className="p-6 space-y-4 border-b border-border">
              <div className="flex items-start gap-4">
                <Skeleton className="h-14 w-14 rounded-xl" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-5 w-1/2" />
                  <Skeleton className="h-4 w-2/3" />
                  <Skeleton className="h-3 w-3/4" />
                </div>
              </div>
              <div className="flex gap-1.5">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Skeleton key={i} className="h-4 w-16 rounded-full" />
                ))}
              </div>
            </div>
          ) : agent ? (
            <div className="relative overflow-hidden border-b border-border bg-gradient-to-br from-emerald-500/10 via-teal-500/5 to-transparent p-6 pb-5">
              <div className="bg-grid absolute inset-0 opacity-30" />
              <div className="relative flex items-start gap-4">
                {/* 渐变图标头像 */}
                <div
                  className={cn(
                    'flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-md',
                    info?.gradient
                  )}
                >
                  <Icon className="h-7 w-7" />
                </div>
                {/* 名称、类型徽章、状态点、模型 */}
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-lg font-bold leading-tight truncate">{agent.name}</span>
                    <Badge variant="outline" className="h-5 text-[10px] font-normal">
                      {info?.label}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="inline-flex items-center gap-1">
                      <span className={cn('h-1.5 w-1.5 rounded-full', statusMeta.dot)} />
                      <span className={statusMeta.text}>{statusMeta.label}</span>
                    </span>
                    <span className="text-muted-foreground">·</span>
                    <span className="text-muted-foreground font-mono">{agent.model}</span>
                  </div>
                  {agent.description && (
                    <p className="text-sm text-muted-foreground leading-relaxed line-clamp-3 pt-1">
                      {agent.description}
                    </p>
                  )}
                </div>
              </div>

              {/* capabilities + tags */}
              {(agent.capabilities || agent.tags) && (
                <div className="relative mt-4 flex flex-col gap-2">
                  {agent.capabilities && (
                    <div className="flex flex-wrap gap-1.5">
                      {agent.capabilities
                        .split(/[,，]/)
                        .map((s) => s.trim())
                        .filter(Boolean)
                        .map((c, i) => (
                          <Badge
                            key={`cap-${i}`}
                            className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 text-[10px] font-normal"
                          >
                            {c}
                          </Badge>
                        ))}
                    </div>
                  )}
                  {agent.tags && (
                    <div className="flex flex-wrap gap-1.5">
                      {agent.tags
                        .split(/[,，]/)
                        .map((s) => s.trim())
                        .filter(Boolean)
                        .map((t, i) => (
                          <Badge
                            key={`tag-${i}`}
                            variant="outline"
                            className="text-[10px] font-normal text-muted-foreground"
                          >
                            #{t}
                          </Badge>
                        ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : null}
        </SheetHeader>

        {/* 内容主体 */}
        {!showSkeleton && error ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-4 p-6 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-rose-500/10">
              <AlertCircle className="h-6 w-6 text-rose-500" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-medium">加载失败</p>
              <p className="text-xs text-muted-foreground max-w-xs break-words">{error}</p>
            </div>
            <Button variant="outline" size="sm" onClick={handleRetry}>
              <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
              重试
            </Button>
          </div>
        ) : (
          <ScrollArea className="flex-1">
            <div className="p-6 space-y-6">
              {showSkeleton || !agent || !stats ? (
                <DetailSkeleton />
              ) : (
                <>
                  {/* 1. 运行概览 */}
                  <Section title="运行概览">
                    <div className="grid grid-cols-2 gap-3">
                      <StatCard
                        label="总运行次数"
                        value={stats.totalRuns.toLocaleString()}
                        icon={Activity}
                        gradient="from-emerald-500 to-teal-600"
                        sub={`${stats.failedRuns} 次失败`}
                      />
                      <StatCard
                        label="成功率"
                        value={`${stats.successRate.toFixed(1)}%`}
                        icon={CheckCircle2}
                        gradient="from-green-500 to-emerald-600"
                        sub={`${stats.successRuns}/${stats.totalRuns} 成功`}
                        progress={stats.successRate}
                      />
                      <StatCard
                        label="平均耗时"
                        value={formatDuration(stats.avgDuration)}
                        icon={Clock}
                        gradient="from-cyan-500 to-teal-500"
                        sub={`均值 ${formatTokens(stats.avgTokens)} token`}
                      />
                      <StatCard
                        label="总 Token"
                        value={formatTokens(stats.totalTokens)}
                        icon={Zap}
                        gradient="from-amber-500 to-orange-500"
                        sub="累计消耗"
                      />
                    </div>
                  </Section>

                  {/* 2. 近 14 天运行趋势 */}
                  <Section title="近 14 天运行趋势" desc="每日运行次数">
                    <div className="rounded-xl border border-border bg-card/40 p-3">
                      <ResponsiveContainer width="100%" height={120}>
                        <AreaChart data={stats.daily} margin={{ top: 4, right: 4, bottom: 0, left: -20 }}>
                          <defs>
                            <linearGradient id="agentDetailRuns" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#10b981" stopOpacity={0.4} />
                              <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                            </linearGradient>
                          </defs>
                          <XAxis
                            dataKey="date"
                            tick={{ fontSize: 10 }}
                            className="text-muted-foreground"
                            tickLine={false}
                            axisLine={false}
                            interval="preserveStartEnd"
                          />
                          <YAxis
                            tick={{ fontSize: 10 }}
                            className="text-muted-foreground"
                            tickLine={false}
                            axisLine={false}
                            allowDecimals={false}
                            width={32}
                          />
                          <RTooltip
                            contentStyle={{
                              background: 'var(--card)',
                              border: '1px solid var(--border)',
                              borderRadius: 8,
                              fontSize: 12,
                            }}
                          />
                          <Area
                            type="monotone"
                            dataKey="runs"
                            stroke="#10b981"
                            strokeWidth={2}
                            fill="url(#agentDetailRuns)"
                            name="运行次数"
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  </Section>

                  {/* 3. 配置信息 */}
                  <Section title="配置信息">
                    <div className="space-y-3">
                      <ConfigRow label="模型" icon={Cpu}>
                        <code className="font-mono text-xs px-2 py-0.5 rounded bg-muted">
                          {agent.model}
                        </code>
                      </ConfigRow>
                      <ConfigRow label="温度" icon={Sparkles}>
                        <div className="flex items-center gap-2 w-36">
                          <Progress
                            value={(agent.temperature / 2) * 100}
                            className="h-1.5"
                          />
                          <span className="text-xs font-mono tabular-nums w-8 text-right">
                            {agent.temperature.toFixed(2)}
                          </span>
                        </div>
                      </ConfigRow>
                      <ConfigRow label="创建时间" icon={Calendar}>
                        <span className="text-xs text-muted-foreground">
                          {new Date(agent.createdAt).toLocaleString('zh-CN')}
                        </span>
                      </ConfigRow>

                      {/* 系统提示词折叠展示 */}
                      <Collapsible open={promptOpen} onOpenChange={setPromptOpen}>
                        <CollapsibleTrigger asChild>
                          <button
                            type="button"
                            className="flex w-full items-center justify-between rounded-lg border border-border bg-card/40 px-3 py-2 text-left transition-colors hover:bg-accent/40"
                          >
                            <div className="flex items-center gap-2">
                              <MessageSquare className="h-3.5 w-3.5 text-emerald-500" />
                              <span className="text-xs font-medium">系统提示词</span>
                              <Badge variant="outline" className="h-4 text-[10px] font-normal">
                                {promptOpen ? '点击收起' : '点击展开'}
                              </Badge>
                            </div>
                            {promptOpen ? (
                              <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
                            )}
                          </button>
                        </CollapsibleTrigger>
                        <CollapsibleContent>
                          <pre className="mt-2 whitespace-pre-wrap break-words rounded-lg border border-border bg-muted/40 p-3 font-mono text-xs leading-relaxed text-muted-foreground max-h-64 overflow-y-auto">
                            {agent.systemPrompt || '（未设置系统提示词）'}
                          </pre>
                        </CollapsibleContent>
                      </Collapsible>
                    </div>
                  </Section>

                  {/* 4. 近期会话 */}
                  <Section title="近期会话" desc={`最多展示 5 条`}>
                    {stats.conversations.length === 0 ? (
                      <EmptyHint icon={MessageSquare} text="暂无会话记录" />
                    ) : (
                      <div className="space-y-1.5">
                        {stats.conversations.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => handleConversationClick(c.id)}
                            className="group flex w-full items-center gap-3 rounded-lg border border-border bg-card/40 p-2.5 text-left transition-all hover:border-emerald-500/40 hover:bg-accent/40"
                          >
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-500">
                              <MessageSquare className="h-4 w-4" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="text-sm font-medium truncate">
                                {c.title || '未命名会话'}
                              </div>
                              <div className="text-[11px] text-muted-foreground mt-0.5">
                                {c._count.messages} 条消息 · {formatRelativeTime(c.updatedAt)}
                              </div>
                            </div>
                            <ChevronRight className="h-4 w-4 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity" />
                          </button>
                        ))}
                      </div>
                    )}
                  </Section>

                  {/* 5. 近期任务 */}
                  <Section title="近期任务" desc={`最多展示 5 条`}>
                    {stats.tasks.length === 0 ? (
                      <EmptyHint icon={ListTodo} text="暂无任务记录" />
                    ) : (
                      <div className="space-y-1.5">
                        {stats.tasks.map((t) => {
                          const sm = TASK_STATUS_META[t.status] ?? TASK_STATUS_META.pending
                          const pm = PRIORITY_META[t.priority] ?? PRIORITY_META.medium
                          return (
                            <button
                              key={t.id}
                              type="button"
                              onClick={handleTaskClick}
                              className="group flex w-full items-start gap-3 rounded-lg border border-border bg-card/40 p-2.5 text-left transition-all hover:border-emerald-500/40 hover:bg-accent/40"
                            >
                              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-500/10 text-teal-500">
                                <ListTodo className="h-4 w-4" />
                              </div>
                              <div className="min-w-0 flex-1 space-y-1.5">
                                <div className="text-sm font-medium truncate">{t.title}</div>
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <Badge
                                    variant="outline"
                                    className={cn('h-4 text-[10px] font-normal', sm.cls)}
                                  >
                                    {sm.label}
                                  </Badge>
                                  <Badge
                                    variant="outline"
                                    className={cn('h-4 text-[10px] font-normal', pm.cls)}
                                  >
                                    优先级 {pm.label}
                                  </Badge>
                                  <span className="text-[11px] text-muted-foreground">
                                    {formatRelativeTime(t.createdAt)}
                                  </span>
                                </div>
                                <div className="flex items-center gap-2">
                                  <Progress value={t.progress} className="h-1 flex-1" />
                                  <span className="text-[10px] text-muted-foreground tabular-nums w-8 text-right">
                                    {t.progress}%
                                  </span>
                                </div>
                              </div>
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </Section>

                  {/* 6. 运行时管理：记忆 + 做梦 */}
                  <Section title="运行时管理" desc="记忆模块 + 做梦模块">
                    {/* 记忆统计卡片 */}
                    <div className="grid grid-cols-2 gap-2">
                      <div className="rounded-lg border border-border bg-card/50 p-2.5">
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-[10px] text-muted-foreground">总记忆</span>
                          <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400">{runtimeStats?.totalMemories ?? 0}</span>
                        </div>
                        <div className="flex gap-1">
                          <Badge variant="outline" className="h-4 text-[9px] px-1">短期 {runtimeStats?.shortTermMemories ?? 0}</Badge>
                          <Badge variant="outline" className="h-4 text-[9px] px-1 border-emerald-500/30 text-emerald-600 dark:text-emerald-400">长期 {runtimeStats?.longTermMemories ?? 0}</Badge>
                        </div>
                      </div>
                      <div className="rounded-lg border border-border bg-card/50 p-2.5">
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-[10px] text-muted-foreground">做梦次数</span>
                          <span className="text-[10px] font-mono text-violet-600 dark:text-violet-400">{runtimeStats?.totalDreams ?? 0}</span>
                        </div>
                        <div className="text-[9px] text-muted-foreground">
                          {runtimeStats?.lastDreamAt ? `上次: ${formatRelativeTime(runtimeStats.lastDreamAt)}` : '尚未做梦'}
                        </div>
                      </div>
                    </div>

                    {/* 记忆详情折叠 */}
                    <Collapsible open={memoriesOpen} onOpenChange={setMemoriesOpen}>
                      <CollapsibleTrigger asChild>
                        <button className="flex w-full items-center justify-between rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs hover:bg-muted/60 transition-colors">
                          <span className="flex items-center gap-1.5">
                            <span className="flex h-3.5 w-3.5 items-center justify-center rounded-full bg-emerald-500/20 text-[8px]">🧠</span>
                            <span className="font-medium">记忆详情</span>
                            {runtimeStats && (
                              <span className="text-[10px] text-muted-foreground">
                                平均重要性 {(runtimeStats.avgImportance * 100).toFixed(0)}%
                              </span>
                            )}
                          </span>
                          <ChevronDown className={cn('h-3.5 w-3.5 text-muted-foreground transition-transform', memoriesOpen && 'rotate-180')} />
                        </button>
                      </CollapsibleTrigger>
                      <CollapsibleContent className="pt-2">
                        <MemoryList agentId={detailAgentId!} />
                      </CollapsibleContent>
                    </Collapsible>

                    {/* 做梦按钮 */}
                    <div className="flex gap-2">
                      <Button
                        onClick={handleDream}
                        disabled={dreaming}
                        size="sm"
                        className="flex-1 h-8 bg-gradient-to-br from-violet-500 to-purple-600 hover:from-violet-600 hover:to-purple-700 text-white"
                      >
                        {dreaming ? (
                          <>
                            <RefreshCw className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                            做梦中…
                          </>
                        ) : (
                          <>
                            <span className="mr-1">🌙</span>
                            触发做梦
                          </>
                        )}
                      </Button>
                      <Button
                        onClick={handleClearMemories}
                        disabled={dreaming}
                        variant="outline"
                        size="sm"
                        className="h-8 border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                      >
                        清空记忆
                      </Button>
                    </div>
                  </Section>

                  {/* 7. 版本历史 */}
                  <Section title="版本历史" desc={`${versions.length} 个版本快照`}>
                    <Collapsible open={versionsOpen} onOpenChange={setVersionsOpen}>
                      <CollapsibleTrigger asChild>
                        <button className="flex w-full items-center justify-between rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs hover:bg-muted/60 transition-colors">
                          <span className="flex items-center gap-1.5">
                            <History className="h-3.5 w-3.5 text-violet-500" />
                            <span className="font-medium">配置版本管理</span>
                            {versions.length > 0 && (
                              <Badge variant="outline" className="h-4 text-[9px] px-1.5 font-mono">
                                v1 → v{versions[0].version}
                              </Badge>
                            )}
                          </span>
                          <ChevronDown className={cn('h-3.5 w-3.5 text-muted-foreground transition-transform', versionsOpen && 'rotate-180')} />
                        </button>
                      </CollapsibleTrigger>
                      <CollapsibleContent className="space-y-1.5 pt-2">
                        {versions.length === 0 ? (
                          <div className="rounded-lg border border-dashed border-border p-4 text-center">
                            <History className="h-5 w-5 mx-auto text-muted-foreground/50 mb-1" />
                            <p className="text-[11px] text-muted-foreground">暂无版本记录</p>
                            <p className="text-[10px] text-muted-foreground/70 mt-0.5">编辑配置后会自动创建快照</p>
                          </div>
                        ) : (
                          <div className="max-h-64 overflow-y-auto scrollbar-thin space-y-1.5 pr-1">
                            {versions.map((v, idx) => (
                              <div
                                key={v.id}
                                className={cn(
                                  'group rounded-lg border p-2.5 transition-all',
                                  idx === 0
                                    ? 'border-emerald-500/30 bg-emerald-500/[0.03]'
                                    : 'border-border bg-card/50 hover:border-violet-500/40'
                                )}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className={cn(
                                      'flex h-5 w-5 shrink-0 items-center justify-center rounded text-[9px] font-mono font-bold',
                                      idx === 0
                                        ? 'bg-emerald-500 text-white'
                                        : 'bg-muted text-muted-foreground'
                                    )}>
                                      {v.version}
                                    </span>
                                    <span className="text-xs font-medium truncate">{v.name}</span>
                                    {idx === 0 && (
                                      <Badge className="h-3.5 text-[9px] px-1 py-0 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-0">
                                        最新
                                      </Badge>
                                    )}
                                  </div>
                                  <span className="text-[10px] text-muted-foreground shrink-0">
                                    {formatRelativeTime(v.createdAt)}
                                  </span>
                                </div>
                                <div className="mt-1 flex items-center gap-2 text-[10px] text-muted-foreground">
                                  <span className="font-mono">{v.model}</span>
                                  <span>·</span>
                                  <span>T={v.temperature.toFixed(2)}</span>
                                  {v.capabilities && (
                                    <>
                                      <span>·</span>
                                      <span className="truncate">{v.capabilities.split(/[,，]/)[0]}</span>
                                    </>
                                  )}
                                </div>
                                {v.note && (
                                  <p className="mt-1 text-[10px] text-muted-foreground/80 line-clamp-1">
                                    {v.note}
                                  </p>
                                )}
                                {idx !== 0 && (
                                  <button
                                    type="button"
                                    onClick={() => handleRollback(v.id, v.version)}
                                    disabled={rollingBack !== null}
                                    className="mt-1.5 flex items-center gap-1 text-[10px] text-violet-600 dark:text-violet-400 hover:underline disabled:opacity-50"
                                  >
                                    {rollingBack === v.id ? (
                                      <RefreshCw className="h-2.5 w-2.5 animate-spin" />
                                    ) : (
                                      <RotateCcw className="h-2.5 w-2.5" />
                                    )}
                                    {rollingBack === v.id ? '回滚中…' : '回滚到此版本'}
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </CollapsibleContent>
                    </Collapsible>
                  </Section>

                  {/* 7. 底部操作 */}
                  <div className="flex gap-2 pt-1">
                    <Button
                      onClick={handleStartConversation}
                      className="flex-1 bg-gradient-to-br from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white"
                    >
                      <MessageSquare className="h-4 w-4 mr-1.5" />
                      开始对话
                    </Button>
                    <Button onClick={handleViewAnalytics} variant="outline" className="flex-1">
                      <BarChart2 className="h-4 w-4 mr-1.5" />
                      查看分析
                    </Button>
                  </div>
                </>
              )}
            </div>
          </ScrollArea>
        )}
      </SheetContent>
    </Sheet>
  )
}

// ---------- 子组件 ----------

// 记忆列表组件
function MemoryList({ agentId }: { agentId: string }) {
  const [memories, setMemories] = useState<Array<{
    id: string; type: string; category: string; content: string; summary: string;
    importance: number; accessCount: number; decay: number; source: string; createdAt: string; tags: string;
    helpfulCredits?: number; harmfulCredits?: number;
  }>>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    api<{ memories?: typeof memories; items?: typeof memories }>(`/api/agents/${agentId}/memories?limit=20`)
      .then((res) => setMemories(res.memories || res.items || []))
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [agentId])

  if (loading) {
    return <div className="space-y-1.5">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
  }

  if (memories.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border p-3 text-center">
        <p className="text-[11px] text-muted-foreground">暂无记忆</p>
        <p className="text-[10px] text-muted-foreground/70 mt-0.5">对话后会自动提取记忆</p>
      </div>
    )
  }

  const typeColors: Record<string, string> = {
    short_term: 'bg-muted text-muted-foreground',
    long_term: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
    preference: 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400',
    fact: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
    skill: 'bg-violet-500/10 text-violet-600 dark:text-violet-400',
  }
  const typeLabels: Record<string, string> = {
    short_term: '短期',
    long_term: '长期',
    preference: '偏好',
    fact: '事实',
    skill: '技能',
    episodic: '情景',
    semantic: '语义',
  }

  return (
    <div className="max-h-48 overflow-y-auto scrollbar-thin space-y-1.5 pr-1">
      {memories.map((m) => (
        <div key={m.id} className="group rounded-md border border-border bg-card/50 p-2 hover:border-emerald-500/40 transition-colors">
          <div className="flex items-start justify-between gap-1.5">
            <span className={cn('shrink-0 rounded px-1 py-0.5 text-[8px] font-medium', typeColors[m.type] || typeColors.short_term)}>
              {typeLabels[m.type] || m.type}
            </span>
            <span className="text-[9px] text-muted-foreground tabular-nums shrink-0">
              {(m.importance * 100).toFixed(0)}%
            </span>
          </div>
          <p className="text-[11px] leading-snug mt-1 line-clamp-2">{m.content}</p>
          <div className="flex items-center gap-2 mt-1 text-[9px] text-muted-foreground">
            <span>访问 {m.accessCount} 次</span>
            <span>·</span>
            <span>衰减 {(m.decay * 100).toFixed(0)}%</span>
            {((m.helpfulCredits ?? 0) + (m.harmfulCredits ?? 0) > 0) && (
              <>
                <span>·</span>
                <span className={getMemoryUtility(m) >= 0.6 ? 'text-emerald-600 dark:text-emerald-400' : getMemoryUtility(m) <= 0.4 ? 'text-rose-600 dark:text-rose-400' : ''}>
                  反馈效用 {Math.round(getMemoryUtility(m) * 100)}%
                </span>
              </>
            )}
            {m.source === 'dream' && <><span>·</span><span className="text-violet-500">来自做梦</span></>}
          </div>
        </div>
      ))}
    </div>
  )
}

// 区块标题
function Section({
  title,
  desc,
  children,
}: {
  title: string
  desc?: string
  children: ReactNode
}) {
  return (
    <section className="space-y-3">
      <div className="flex items-baseline justify-between">
        <h3 className="text-sm font-semibold">{title}</h3>
        {desc && <span className="text-[11px] text-muted-foreground">{desc}</span>}
      </div>
      {children}
    </section>
  )
}

// 小统计卡
function StatCard({
  label,
  value,
  icon: Icon,
  gradient,
  sub,
  progress,
}: {
  label: string
  value: string
  icon: LucideIcon
  gradient: string
  sub?: string
  progress?: number
}) {
  return (
    <div className="relative overflow-hidden rounded-xl border border-border bg-card/50 p-3">
      <div
        className={cn(
          'absolute -right-4 -top-4 h-16 w-16 rounded-full bg-gradient-to-br opacity-10 blur-xl',
          gradient
        )}
      />
      <div className="flex items-center justify-between">
        <span className="text-[11px] text-muted-foreground">{label}</span>
        <div
          className={cn(
            'flex h-6 w-6 items-center justify-center rounded-md bg-gradient-to-br text-white',
            gradient
          )}
        >
          <Icon className="h-3 w-3" />
        </div>
      </div>
      <div className="mt-1 text-lg font-bold tabular-nums">{value}</div>
      {progress !== undefined && <Progress value={progress} className="h-1 mt-1.5" />}
      {sub && <p className="text-[10px] text-muted-foreground mt-1 truncate">{sub}</p>}
    </div>
  )
}

// 配置行：左标签 + 右值
function ConfigRow({
  label,
  icon: Icon,
  children,
}: {
  label: string
  icon: LucideIcon
  children: ReactNode
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="flex items-center gap-2">
        <Icon className="h-3.5 w-3.5 text-muted-foreground" />
        <span className="text-xs text-muted-foreground">{label}</span>
      </div>
      {children}
    </div>
  )
}

// 空状态提示
function EmptyHint({ icon: Icon, text }: { icon: LucideIcon; text: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border py-6 text-center">
      <Icon className="h-5 w-5 text-muted-foreground/50" />
      <p className="text-xs text-muted-foreground">{text}</p>
    </div>
  )
}

// 详情加载骨架
function DetailSkeleton() {
  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <Skeleton className="h-4 w-24" />
        <div className="grid grid-cols-2 gap-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-20 rounded-xl" />
          ))}
        </div>
      </div>
      <div className="space-y-3">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-32 rounded-xl" />
      </div>
      <div className="space-y-3">
        <Skeleton className="h-4 w-20" />
        <Skeleton className="h-8 rounded-lg" />
        <Skeleton className="h-8 rounded-lg" />
      </div>
      <div className="space-y-3">
        <Skeleton className="h-4 w-24" />
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-12 rounded-lg" />
        ))}
      </div>
    </div>
  )
}
