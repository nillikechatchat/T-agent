'use client'

// 记忆与做梦管理视图
// 独立顶级视图，包含：智能体选择 + 记忆列表/检索/管理 + 做梦历史/触发 + 统计概览

import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { api, apiFetch } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useAppStore } from '@/lib/store'
import { getAgentTypeInfo, getOptimizationDirection } from '@/lib/agents'
import { PLATFORM_VERSION } from '@/lib/version'
import { getMemoryUtility } from '@/lib/memory-learning'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { ScrollArea } from '@/components/ui/scroll-area'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Brain,
  Moon,
  Search,
  Trash2,
  Pencil,
  Bot,
  Clock,
  TrendingUp,
  Sparkles,
  RefreshCw,
  Plus,
  Filter,
  Zap,
  Loader2,
  Eye,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Info,
  Database,
  Activity,
  ChevronDown,
  BookmarkPlus,
} from 'lucide-react'

// ---------- 类型定义 ----------
interface Agent {
  id: string
  name: string
  type: string
  description: string
  status: string
}

interface MemoryItem {
  id: string
  type: string
  category: string
  content: string
  summary: string
  importance: number
  accessCount: number
  decay: number
  source: string
  sourceId: string
  tags: string
  helpfulCredits?: number
  harmfulCredits?: number
  lastFeedbackAt?: string | null
  createdAt: string
  lastAccessed: string
  consolidated: boolean
}

interface DreamItem {
  id: string
  type: string
  status: string
  summary: string
  newMemories: number
  consolidated: number
  forgotten: number
  duration: number
  createdAt: string
  completedAt: string | null
  // 做梦详情字段（后端 Dream 表的 JSON 字符串）
  inputMemories?: string      // 被处理的记忆 id 数组（JSON 字符串）
  outputInsights?: string     // 生成的洞察文本数组（JSON 字符串）
  model?: string
}

interface RuntimeStats {
  totalMemories: number
  shortTermMemories: number
  longTermMemories: number
  preferences: number
  avgImportance: number
  totalDreams: number
  lastDreamAt: string | null
}

// ---------- 类型样式映射 ----------
const TYPE_META: Record<string, { label: string; color: string; bg: string }> = {
  short_term: { label: '短期', color: 'text-muted-foreground', bg: 'bg-muted' },
  long_term: { label: '长期', color: 'text-emerald-600 dark:text-emerald-400', bg: 'bg-emerald-500/10' },
  preference: { label: '偏好', color: 'text-cyan-600 dark:text-cyan-400', bg: 'bg-cyan-500/10' },
  fact: { label: '事实', color: 'text-amber-600 dark:text-amber-400', bg: 'bg-amber-500/10' },
  skill: { label: '技能', color: 'text-violet-600 dark:text-violet-400', bg: 'bg-violet-500/10' },
  episodic: { label: '情景', color: 'text-pink-600 dark:text-pink-400', bg: 'bg-pink-500/10' },
  semantic: { label: '语义', color: 'text-teal-600 dark:text-teal-400', bg: 'bg-teal-500/10' },
}

const SOURCE_META: Record<string, { label: string; icon: typeof Brain }> = {
  conversation: { label: '对话', icon: Bot },
  dream: { label: '做梦', icon: Moon },
  manual: { label: '手动', icon: Plus },
  system: { label: '系统', icon: Info },
}

const DREAM_TYPE_META: Record<string, { label: string; color: string; icon: typeof Moon }> = {
  consolidation: { label: '记忆整理', color: 'text-violet-600 dark:text-violet-400', icon: Brain },
  insight: { label: '洞察生成', color: 'text-emerald-600 dark:text-emerald-400', icon: Sparkles },
  rehearsal: { label: '记忆强化', color: 'text-cyan-600 dark:text-cyan-400', icon: RefreshCw },
  nightmare: { label: '异常检测', color: 'text-rose-600 dark:text-rose-400', icon: AlertTriangle },
}

function formatRelativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const s = Math.floor(diff / 1000)
  if (s < 60) return '刚刚'
  const m = Math.floor(s / 60)
  if (m < 60) return `${m} 分钟前`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h} 小时前`
  const d = Math.floor(h / 24)
  return `${d} 天前`
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`
  const s = ms / 1000
  if (s < 60) return `${s.toFixed(1)}s`
  const m = Math.floor(s / 60)
  return `${m}m${Math.round(s % 60)}s`
}

// ====================================================
// 主视图
// ====================================================
export function MemoryView() {
  const { setDetailAgentId } = useAppStore()
  const [agents, setAgents] = useState<Agent[]>([])
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null)
  const [loadingAgents, setLoadingAgents] = useState(true)

  const [stats, setStats] = useState<RuntimeStats | null>(null)
  const [memories, setMemories] = useState<MemoryItem[]>([])
  const [dreams, setDreams] = useState<DreamItem[]>([])
  const [loadingMem, setLoadingMem] = useState(true)
  const [loadingDreams, setLoadingDreams] = useState(true)

  // 筛选
  const [searchQuery, setSearchQuery] = useState('')
  const [typeFilter, setTypeFilter] = useState<string>('all')
  const [tab, setTab] = useState<'memories' | 'dreams' | 'optimization'>('memories')

  // 做梦
  const [dreaming, setDreaming] = useState(false)
  const [clearOpen, setClearOpen] = useState(false)

  // 加载智能体列表
  useEffect(() => {
    api<{ agents: Agent[] }>('/api/agents')
      .then((res) => {
        setAgents(res.agents)
        if (res.agents.length > 0) setSelectedAgentId(res.agents[0].id)
      })
      .catch((e) => toast.error('加载智能体失败', { description: (e as Error).message }))
      .finally(() => setLoadingAgents(false))
  }, [])

  const currentAgent = useMemo(() => agents.find((a) => a.id === selectedAgentId) || null, [agents, selectedAgentId])

  // 加载记忆+统计+做梦
  const loadData = useCallback(async () => {
    if (!selectedAgentId) return
    setLoadingMem(true)
    setLoadingDreams(true)
    try {
      const [memRes, statsRes, dreamRes] = await Promise.all([
        api<{ memories: MemoryItem[]; total: number }>(`/api/agents/${selectedAgentId}/memories?limit=100${searchQuery ? `&q=${encodeURIComponent(searchQuery)}` : ''}${typeFilter !== 'all' ? `&type=${typeFilter}` : ''}`),
        api<{ stats: RuntimeStats }>(`/api/agents/${selectedAgentId}/runtime-stats`).catch(() => ({ stats: null })),
        api<{ dreams: DreamItem[] }>(`/api/agents/${selectedAgentId}/dreams`).catch(() => ({ dreams: [] })),
      ])
      setMemories(memRes.memories || [])
      setStats(statsRes.stats)
      setDreams(dreamRes.dreams || [])
    } catch (e) {
      toast.error('加载失败', { description: (e as Error).message })
    } finally {
      setLoadingMem(false)
      setLoadingDreams(false)
    }
  }, [selectedAgentId, searchQuery, typeFilter])

  useEffect(() => {
    loadData()
  }, [loadData])

  // 仅刷新记忆列表（轮询用，避免重复拉统计/做梦，减少请求）
  const loadMemoriesOnly = useCallback(async () => {
    if (!selectedAgentId) return
    try {
      const memRes = await api<{ memories: MemoryItem[]; total: number }>(`/api/agents/${selectedAgentId}/memories?limit=100${searchQuery ? `&q=${encodeURIComponent(searchQuery)}` : ''}${typeFilter !== 'all' ? `&type=${typeFilter}` : ''}`)
      setMemories(memRes.memories || [])
    } catch {
      // 轮询失败静默，不打扰用户
    }
  }, [selectedAgentId, searchQuery, typeFilter])

  // 30 秒轮询：对话后无需手动切换智能体即可看到新记忆
  useEffect(() => {
    if (!selectedAgentId) return
    const timer = setInterval(() => {
      loadMemoriesOnly()
    }, 30000)
    return () => clearInterval(timer)
  }, [selectedAgentId, loadMemoriesOnly])

  // 搜索防抖
  useEffect(() => {
    if (!selectedAgentId) return
    const t = setTimeout(loadData, 300)
    return () => clearTimeout(t)
  }, [searchQuery, typeFilter, loadData])

  // 触发做梦
  const handleDream = async () => {
    if (!selectedAgentId) return
    setDreaming(true)
    try {
      const res = await api<{ dream: { summary: string; newMemories: number; consolidated: number; forgotten: number }; insights: string[] }>(`/api/agents/${selectedAgentId}/dreams`, {
        method: 'POST',
        body: JSON.stringify({ type: 'consolidation' }),
      })
      toast.success('做梦完成', {
        description: res.dream.summary || `整理 ${res.dream.consolidated} 条，生成 ${res.dream.newMemories} 条洞察`,
      })
      await loadData()
      // 滚动到顶部，让用户立刻看到刚生成的做梦卡片及洞察详情
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' })
      }
    } catch (e) {
      toast.error('做梦失败', { description: (e as Error).message })
    } finally {
      setDreaming(false)
    }
  }

  // 删除单条记忆
  const handleDeleteMemory = async (id: string) => {
    try {
      await api(`/api/agents/${selectedAgentId}/memories?memoryId=${id}`, { method: 'DELETE' })
      setMemories((prev) => prev.filter((m) => m.id !== id))
      toast.success('记忆已删除')
    } catch (e) {
      toast.error('删除失败', { description: (e as Error).message })
    }
  }

  // 清空记忆
  const handleClearAll = async () => {
    setClearOpen(false)
    try {
      await api(`/api/agents/${selectedAgentId}/memories?clearAll=true`, { method: 'DELETE' })
      toast.success('已清空所有记忆')
      setMemories([])
      await loadData()
    } catch (e) {
      toast.error('清空失败', { description: (e as Error).message })
    }
  }

  // 手动添加记忆
  const [addOpen, setAddOpen] = useState(false)
  const [addContent, setAddContent] = useState('')
  const [addType, setAddType] = useState('long_term')
  const [addImportance, setAddImportance] = useState('0.7')

  const handleAddMemory = async () => {
    if (!addContent.trim()) return
    try {
      await api(`/api/agents/${selectedAgentId}/memories`, {
        method: 'POST',
        body: JSON.stringify({
          content: addContent.trim(),
          type: addType,
          importance: parseFloat(addImportance) || 0.5,
          source: 'manual',
        }),
      })
      toast.success('记忆已添加')
      setAddContent('')
      setAddOpen(false)
      await loadData()
    } catch (e) {
      toast.error('添加失败', { description: (e as Error).message })
    }
  }

  // 编辑记忆
  const [editOpen, setEditOpen] = useState(false)
  const [editMem, setEditMem] = useState<MemoryItem | null>(null)
  const [editContent, setEditContent] = useState('')
  const [editType, setEditType] = useState('long_term')
  const [editImportance, setEditImportance] = useState('0.7')
  const [editSummary, setEditSummary] = useState('')
  const [editTags, setEditTags] = useState('')

  const handleOpenEdit = (memory: MemoryItem) => {
    setEditMem(memory)
    setEditContent(memory.content)
    setEditType(memory.type)
    setEditImportance(String(memory.importance ?? 0.5))
    setEditSummary(memory.summary ?? '')
    setEditTags(memory.tags ?? '')
    setEditOpen(true)
  }

  const handleSaveEdit = async () => {
    if (!editMem || !editContent.trim()) return
    try {
      await api(`/api/agents/${selectedAgentId}/memories?memoryId=${editMem.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          content: editContent.trim(),
          type: editType,
          importance: parseFloat(editImportance) || 0.5,
          summary: editSummary.trim() || undefined,
          tags: editTags.trim() || undefined,
        }),
      })
      toast.success('记忆已更新')
      setEditOpen(false)
      await loadData()
    } catch (e) {
      toast.error('编辑失败', { description: (e as Error).message })
    }
  }

  // 收录记忆到知识库
  const saveMemoryToKnowledge = async (memory: MemoryItem) => {
    try {
      const res = await apiFetch('/api/knowledge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: (memory.summary || memory.content).slice(0, 40),
          content: memory.content,
          category: 'note',
          source: 'memory',
          sourceUrl: '',
          tags: memory.tags || '',
        }),
      })
      if (res.ok) {
        toast.success('已收录到知识库')
      } else {
        toast.error('收录失败')
      }
    } catch {
      toast.error('网络错误')
    }
  }

  if (loadingAgents) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-9 w-48" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-24" />)}
        </div>
        <Skeleton className="h-64" />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* 顶部标题区 */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-violet-500 to-purple-600 text-white shadow-sm">
              <Brain className="h-4 w-4" />
            </div>
            <h2 className="text-2xl font-bold tracking-tight">记忆与做梦</h2>
            <Badge variant="outline" className="font-mono text-[10px]">v3.2.0</Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            管理智能体的记忆生命周期：提取 → 检索 → 衰减遗忘 → 做梦整理 → 洞察生成
          </p>
        </div>
        {/* 智能体选择 */}
        <Select value={selectedAgentId || undefined} onValueChange={setSelectedAgentId}>
          <SelectTrigger className="w-full sm:w-52">
            <SelectValue placeholder="选择智能体" />
          </SelectTrigger>
          <SelectContent>
            {agents.map((a) => {
              const info = getAgentTypeInfo(a.type)
              return (
                <SelectItem key={a.id} value={a.id}>
                  <span className="flex items-center gap-2">
                    <span className={cn('h-1.5 w-1.5 rounded-full bg-gradient-to-br', info.gradient)} />
                    {a.name}
                  </span>
                </SelectItem>
              )
            })}
          </SelectContent>
        </Select>
      </div>

      {/* 统计卡片 */}
      {stats && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <StatCard
            icon={Database}
            label="总记忆"
            value={stats.totalMemories ?? 0}
            sub={`短期 ${stats.shortTermMemories ?? 0} · 长期 ${stats.longTermMemories ?? 0}`}
            color="emerald"
          />
          <StatCard
            icon={TrendingUp}
            label="平均重要性"
            value={`${((stats.avgImportance ?? 0) * 100).toFixed(0)}%`}
            sub={(stats.preferences ?? 0) > 0 ? `${stats.preferences} 条偏好` : '暂无偏好'}
            color="cyan"
          />
          <StatCard
            icon={Moon}
            label="做梦次数"
            value={stats.totalDreams ?? 0}
            sub={stats.lastDreamAt ? `上次: ${formatRelativeTime(stats.lastDreamAt)}` : '尚未做梦'}
            color="violet"
          />
          <StatCard
            icon={Activity}
            label="记忆类型"
            value={Object.keys(TYPE_META).filter((t) => memories.some((m) => m.type === t)).length}
            sub={`/ ${Object.keys(TYPE_META).length} 种`}
            color="amber"
          />
        </div>
      )}

      {/* Tab 切换 */}
      <div className="flex items-center gap-2">
        <button
          onClick={() => setTab('memories')}
          className={cn(
            'flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors',
            tab === 'memories' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground'
          )}
        >
          <Brain className="h-3.5 w-3.5" />
          记忆模块
          {stats && <Badge variant="outline" className="ml-1 h-4 text-[9px] px-1.5">{stats.totalMemories}</Badge>}
        </button>
        <button
          onClick={() => setTab('dreams')}
          className={cn(
            'flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors',
            tab === 'dreams' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground'
          )}
        >
          <Moon className="h-3.5 w-3.5" />
          做梦模块
          {stats && <Badge variant="outline" className="ml-1 h-4 text-[9px] px-1.5">{stats.totalDreams}</Badge>}
        </button>
        <button
          onClick={() => setTab('optimization')}
          className={cn(
            'flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors',
            tab === 'optimization' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground'
          )}
        >
          <Sparkles className="h-3.5 w-3.5" />
          优化方向
        </button>
      </div>

      {/* 记忆模块 Tab */}
      {tab === 'memories' && (
        <div className="space-y-4">
          {/* 搜索 + 筛选 + 操作 */}
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜索记忆内容…"
                className="h-9 pl-9"
              />
            </div>
            <Select value={typeFilter} onValueChange={setTypeFilter}>
              <SelectTrigger className="w-full sm:w-36 h-9">
                <Filter className="h-3.5 w-3.5 mr-1.5 text-muted-foreground" />
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">全部类型</SelectItem>
                <SelectItem value="short_term">短期记忆</SelectItem>
                <SelectItem value="long_term">长期记忆</SelectItem>
                <SelectItem value="preference">偏好</SelectItem>
                <SelectItem value="fact">事实</SelectItem>
                <SelectItem value="skill">技能</SelectItem>
              </SelectContent>
            </Select>
            <Button
              variant="outline"
              size="sm"
              className="h-9 shrink-0"
              onClick={() => setAddOpen(true)}
            >
              <Plus className="h-3.5 w-3.5 mr-1" />
              添加
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-9 shrink-0 border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
              onClick={() => setClearOpen(true)}
              disabled={!memories.length}
            >
              <Trash2 className="h-3.5 w-3.5 mr-1" />
              清空
            </Button>
          </div>

          {/* 记忆列表 */}
          {loadingMem ? (
            <div className="space-y-2">
              {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-20" />)}
            </div>
          ) : memories.length === 0 ? (
            <Card className="border-dashed">
              <CardContent className="flex flex-col items-center justify-center gap-3 py-16 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500/15 to-purple-500/10 text-violet-600 dark:text-violet-400 empty-float">
                  <Brain className="h-7 w-7" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-medium">
                    {searchQuery || typeFilter !== 'all' ? '未找到匹配的记忆' : '暂无记忆'}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {searchQuery || typeFilter !== 'all'
                      ? '尝试调整搜索词或筛选条件'
                      : '与该智能体对话后会自动提取记忆，或点击「添加」手动创建'}
                  </p>
                </div>
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {memories.map((m, idx) => {
                const typeMeta = TYPE_META[m.type] || TYPE_META.short_term
                const sourceMeta = SOURCE_META[m.source] || SOURCE_META.system
                const SourceIcon = sourceMeta.icon
                const helpfulCredits = m.helpfulCredits ?? 0
                const harmfulCredits = m.harmfulCredits ?? 0
                const feedbackCredits = helpfulCredits + harmfulCredits
                const utility = getMemoryUtility(m)
                return (
                  <div
                    key={m.id}
                    className="group rounded-xl border border-border bg-card/50 p-3 transition-all hover:border-violet-500/40 hover:shadow-sm stagger-in"
                    style={{ animationDelay: `${Math.min(idx * 30, 300)}ms` }}
                  >
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <div className="flex items-center gap 1.5 flex-wrap">
                        <span className={cn('rounded px-1.5 py-0.5 text-[9px] font-medium', typeMeta.bg, typeMeta.color)}>
                          {typeMeta.label}
                        </span>
                        <span className="flex items-center gap-0.5 text-[9px] text-muted-foreground">
                          <SourceIcon className="h-2.5 w-2.5" />
                          {sourceMeta.label}
                        </span>
                        {m.consolidated && (
                          <span className="text-[9px] text-emerald-600 dark:text-emerald-400">已整理</span>
                        )}
                      </div>
                       <div className="flex items-center gap-1 shrink-0">
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-6 text-xs opacity-0 group-hover:opacity-100 transition-opacity"
                          onClick={() => handleOpenEdit(m)}
                        >
                          <Pencil className="h-3 w-3 mr-1" />
                          编辑
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-6 text-xs opacity-0 group-hover:opacity-100 transition-opacity"
                          onClick={() => saveMemoryToKnowledge(m)}
                        >
                          <BookmarkPlus className="h-3 w-3 mr-1" />
                          收录
                        </Button>
                        <button
                          onClick={() => handleDeleteMemory(m.id)}
                          className="opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-rose-500"
                          aria-label="删除"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                    <p className="text-xs leading-relaxed line-clamp-3">{m.content}</p>
                    {/* 重要性进度条 */}
                    <div className="mt-2 flex items-center gap-2">
                      <div className="flex-1 h-1 rounded-full bg-muted overflow-hidden">
                        <div
                          className={cn(
                            'h-full rounded-full transition-all',
                            (m.importance ?? 0) >= 0.8 ? 'bg-emerald-500' : (m.importance ?? 0) >= 0.5 ? 'bg-amber-500' : 'bg-muted-foreground'
                          )}
                          style={{ width: `${(m.importance ?? 0) * 100}%` }}
                        />
                      </div>
                      <span className="text-[9px] tabular-nums text-muted-foreground shrink-0">
                        {((m.importance ?? 0) * 100).toFixed(0)}%
                      </span>
                    </div>
                    {/* 元信息 */}
                    <div className="mt-1.5 flex items-center gap-3 text-[9px] text-muted-foreground">
                      <span className="flex items-center gap-0.5">
                        <Clock className="h-2.5 w-2.5" />
                        {formatRelativeTime(m.createdAt)}
                      </span>
                      <span>访问 {m.accessCount ?? 0} 次</span>
                      <span>衰减 {((m.decay ?? 0) * 100).toFixed(0)}%</span>
                      {feedbackCredits > 0 && (
                        <span
                          className={cn(
                            'ml-auto',
                            utility >= 0.6 ? 'text-emerald-600 dark:text-emerald-400' : utility <= 0.4 ? 'text-rose-600 dark:text-rose-400' : ''
                          )}
                          title={`有益权重 ${helpfulCredits.toFixed(1)}，无益权重 ${harmfulCredits.toFixed(1)}；Beta 平滑效用`}
                        >
                          反馈效用 {Math.round(utility * 100)}%
                        </span>
                      )}
                    </div>
                    {m.tags && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {m.tags.split(/[,，]/).filter(Boolean).slice(0, 4).map((tag, i) => (
                          <span key={i} className="text-[8px] px-1 rounded bg-muted text-muted-foreground">{tag}</span>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* 做梦模块 Tab */}
      {tab === 'dreams' && (
        <div className="space-y-4">
          {/* 做梦操作栏 */}
          <div className="flex items-center justify-between gap-2 rounded-xl border border-violet-500/20 bg-violet-500/5 p-3">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet-500/10 text-violet-600 dark:text-violet-400">
                <Moon className="h-4 w-4" />
              </div>
              <div>
                <div className="text-xs font-semibold">触发做梦</div>
                <div className="text-[10px] text-muted-foreground">整理短期记忆 → 强化重要记忆 → 生成洞察 → 遗忘冗余</div>
              </div>
            </div>
            <Button
              onClick={handleDream}
              disabled={dreaming || !currentAgent}
              className="bg-gradient-to-br from-violet-500 to-purple-600 hover:from-violet-600 hover:to-purple-700 text-white"
              size="sm"
            >
              {dreaming ? (
                <>
                  <RefreshCw className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                  做梦中…
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5 mr-1.5" />
                  开始做梦
                </>
              )}
            </Button>
          </div>

          {/* 做梦历史 */}
          {loadingDreams ? (
            <div className="space-y-2">
              {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-24" />)}
            </div>
          ) : dreams.length === 0 ? (
            <Card className="border-dashed">
              <CardContent className="flex flex-col items-center justify-center gap-3 py-16 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500/15 to-purple-500/10 text-violet-600 dark:text-violet-400 empty-float">
                  <Moon className="h-7 w-7" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-medium">尚未做梦</p>
                  <p className="text-xs text-muted-foreground">点击上方「开始做梦」整理记忆并生成洞察</p>
                </div>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-3">
              {dreams.map((d, idx) => {
                const dreamMeta = DREAM_TYPE_META[d.type] || DREAM_TYPE_META.consolidation
                const DreamIcon = dreamMeta.icon
                return (
                  <div
                    key={d.id}
                    className="rounded-xl border border-border bg-card/50 p-4 stagger-in"
                    style={{ animationDelay: `${Math.min(idx * 50, 300)}ms` }}
                  >
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <div className="flex items-center gap-2">
                        <div className={cn('flex h-7 w-7 items-center justify-center rounded-lg', 'bg-violet-500/10', dreamMeta.color)}>
                          <DreamIcon className="h-3.5 w-3.5" />
                        </div>
                        <div>
                          <span className="text-xs font-semibold">{dreamMeta.label}</span>
                          <div className="flex items-center gap-1.5 mt-0.5">
                            {d.status === 'completed' ? (
                              <Badge className="h-3.5 text-[9px] px-1 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-0">
                                <CheckCircle2 className="h-2.5 w-2.5 mr-0.5" />
                                完成
                              </Badge>
                            ) : d.status === 'processing' ? (
                              <Badge className="h-3.5 text-[9px] px-1 bg-amber-500/10 text-amber-600 dark:text-amber-400 border-0">
                                <RefreshCw className="h-2.5 w-2.5 mr-0.5 animate-spin" />
                                进行中
                              </Badge>
                            ) : (
                              <Badge className="h-3.5 text-[9px] px-1 bg-rose-500/10 text-rose-600 dark:text-rose-400 border-0">
                                <XCircle className="h-2.5 w-2.5 mr-0.5" />
                                失败
                              </Badge>
                            )}
                            <span className="text-[9px] text-muted-foreground flex items-center gap-0.5">
                              <Clock className="h-2.5 w-2.5" />
                              {formatRelativeTime(d.createdAt)}
                            </span>
                            {d.duration > 0 && (
                              <span className="text-[9px] text-muted-foreground">{formatDuration(d.duration)}</span>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                    {/* 摘要 */}
                    {d.summary && (
                      <p className="text-xs text-muted-foreground leading-relaxed mb-2">{d.summary}</p>
                    )}
                    {/* 统计 */}
                    {d.status === 'completed' && (
                      <div className="grid grid-cols-3 gap-2">
                        <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-2 text-center">
                          <div className="text-sm font-bold tabular-nums text-emerald-600 dark:text-emerald-400">{d.consolidated}</div>
                          <div className="text-[9px] text-muted-foreground">强化记忆</div>
                        </div>
                        <div className="rounded-lg border border-rose-500/20 bg-rose-500/5 p-2 text-center">
                          <div className="text-sm font-bold tabular-nums text-rose-600 dark:text-rose-400">{d.forgotten}</div>
                          <div className="text-[9px] text-muted-foreground">遗忘记忆</div>
                        </div>
                        <div className="rounded-lg border border-violet-500/20 bg-violet-500/5 p-2 text-center">
                          <div className="text-sm font-bold tabular-nums text-violet-600 dark:text-violet-400">{d.newMemories}</div>
                          <div className="text-[9px] text-muted-foreground">新洞察</div>
                        </div>
                      </div>
                    )}
                    {/* 做梦详情 - 可展开查看生成的洞察与处理的记忆 */}
                    {d.inputMemories || d.outputInsights || d.model ? (
                      <details className="mt-2 text-xs">
                        <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
                          查看做梦详情
                        </summary>
                        <div className="mt-2 space-y-2 pl-2 border-l-2 border-border">
                          {d.outputInsights && (() => {
                            try {
                              const insights = JSON.parse(d.outputInsights)
                              return Array.isArray(insights) && insights.length > 0 ? (
                                <div>
                                  <p className="font-medium text-emerald-600 dark:text-emerald-400">洞察生成：</p>
                                  <ul className="list-disc pl-4 space-y-0.5">
                                    {insights.map((ins: string, i: number) => <li key={i}>{ins}</li>)}
                                  </ul>
                                </div>
                              ) : null
                            } catch { return null }
                          })()}
                          {d.inputMemories && (() => {
                            try {
                              const ids = JSON.parse(d.inputMemories)
                              return Array.isArray(ids) && ids.length > 0 ? (
                                <div>
                                  <p className="font-medium text-violet-600 dark:text-violet-400">处理记忆数：{ids.length}</p>
                                </div>
                              ) : null
                            } catch { return null }
                          })()}
                          {d.model && <p className="text-muted-foreground">模型：{d.model}</p>}
                        </div>
                      </details>
                    ) : null}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* 优化方向 Tab */}
      {tab === 'optimization' && (
        <OptimizationTab agentId={selectedAgentId} />
      )}

      {/* 添加记忆 Dialog */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Plus className="h-4 w-4 text-emerald-500" />
              手动添加记忆
            </DialogTitle>
            <DialogDescription>
              手动为当前智能体添加一条记忆记录。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <label className="text-xs text-muted-foreground mb-1 block">记忆内容</label>
              <textarea
                value={addContent}
                onChange={(e) => setAddContent(e.target.value)}
                placeholder="输入记忆内容…"
                rows={3}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm resize-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-muted-foreground mb-1 block">类型</label>
                <Select value={addType} onValueChange={setAddType}>
                  <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="long_term">长期记忆</SelectItem>
                    <SelectItem value="short_term">短期记忆</SelectItem>
                    <SelectItem value="preference">偏好</SelectItem>
                    <SelectItem value="fact">事实</SelectItem>
                    <SelectItem value="skill">技能</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="text-xs text-muted-foreground mb-1 block">重要性 (0-1)</label>
                <Input
                  type="number"
                  value={addImportance}
                  onChange={(e) => setAddImportance(e.target.value)}
                  min="0"
                  max="1"
                  step="0.1"
                  className="h-9"
                />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setAddOpen(false)}>取消</Button>
            <Button size="sm" onClick={handleAddMemory} disabled={!addContent.trim()} className="bg-gradient-to-br from-violet-500 to-purple-600 hover:from-violet-600 hover:to-purple-700 text-white">
              添加
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 编辑记忆 Dialog */}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Pencil className="h-4 w-4 text-amber-500" />
              编辑记忆
            </DialogTitle>
            <DialogDescription>
              修改记忆内容、类型或重要性。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <label className="text-xs text-muted-foreground mb-1 block">摘要</label>
              <Input value={editSummary} onChange={(e) => setEditSummary(e.target.value)} placeholder="可选" className="h-9" />
            </div>
            <div>
              <label className="text-xs text-muted-foreground mb-1 block">记忆内容</label>
              <textarea
                value={editContent}
                onChange={(e) => setEditContent(e.target.value)}
                placeholder="输入记忆内容…"
                rows={3}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm resize-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-muted-foreground mb-1 block">类型</label>
                <Select value={editType} onValueChange={setEditType}>
                  <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="long_term">长期记忆</SelectItem>
                    <SelectItem value="short_term">短期记忆</SelectItem>
                    <SelectItem value="preference">偏好</SelectItem>
                    <SelectItem value="fact">事实</SelectItem>
                    <SelectItem value="skill">技能</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="text-xs text-muted-foreground mb-1 block">重要性 (0-1)</label>
                <Input
                  type="number"
                  value={editImportance}
                  onChange={(e) => setEditImportance(e.target.value)}
                  min="0" max="1" step="0.1"
                  className="h-9"
                />
              </div>
            </div>
            <div>
              <label className="text-xs text-muted-foreground mb-1 block">标签（逗号分隔）</label>
              <Input value={editTags} onChange={(e) => setEditTags(e.target.value)} placeholder="可选" className="h-9" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setEditOpen(false)}>取消</Button>
            <Button size="sm" onClick={handleSaveEdit} disabled={!editContent.trim()}>保存</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 清空确认 */}
      <AlertDialog open={clearOpen} onOpenChange={setClearOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认清空所有记忆？</AlertDialogTitle>
            <AlertDialogDescription>
              此操作将永久删除「{currentAgent?.name}」的所有记忆（共 {stats?.totalMemories ?? 0} 条），且不可恢复。做梦生成的洞察也会被删除。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={handleClearAll} className="bg-destructive text-white hover:bg-destructive/90">
              确认清空
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

// ---------- 优化方向 Tab 子组件 ----------
function OptimizationTab({ agentId }: { agentId: string | null }) {
  const [data, setData] = useState<{
    directions: Array<{
      direction: string; label: string; color: string; description: string;
      techniques: readonly string[];
      articles: Array<{ title: string; url: string; source: string; snippet: string }>;
      papers: Array<{ title: string; url: string; authors: string; tags: string }>;
      count: number;
    }>
    agentAdvice?: Array<{ direction: string; label: string; advice: string; memoryBased: boolean }>
    summary: { totalArticles: number; totalPapers: number; totalDirections: number; topDirection: string | null }
  } | null>(null)
  const [loading, setLoading] = useState(true)

  // 一键优化状态
  const [optimizeOpen, setOptimizeOpen] = useState(false)
  const [selectedDirections, setSelectedDirections] = useState<Set<string>>(new Set())
  const [optimizing, setOptimizing] = useState(false)

  useEffect(() => {
    let cancelled = false
    api<typeof data>(`/api/optimization/directions${agentId ? `?agentId=${agentId}` : ''}`)
      .then((d) => { if (!cancelled) setData(d) })
      .catch(() => { if (!cancelled) setData(null) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [agentId])

  // 一键优化处理
  const handleOptimize = async () => {
    if (!agentId || selectedDirections.size === 0) return
    setOptimizing(true)
    try {
      const res = await api<{ applied: Array<{ direction: string; action: string; result: string }>; message: string }>(
        '/api/optimization/apply',
        {
          method: 'POST',
          body: JSON.stringify({ agentId, directions: Array.from(selectedDirections) }),
        }
      )
      toast.success(res.message)
      setOptimizeOpen(false)
      setSelectedDirections(new Set())
    } catch (e) {
      toast.error('优化失败', { description: (e as Error).message })
    } finally {
      setOptimizing(false)
    }
  }

  if (loading) {
    return <div className="space-y-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-32" />)}</div>
  }

  if (!data) {
    return <Card className="border-dashed"><CardContent className="py-12 text-center text-sm text-muted-foreground">加载优化方向失败</CardContent></Card>
  }

  // 优化方向颜色映射
  const directionColorClass = (color: string) => cn(
    'text-xs px-1.5 py-0.5 rounded font-medium',
    color === 'violet' && 'bg-violet-500/10 text-violet-600 dark:text-violet-400',
    color === 'emerald' && 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
    color === 'cyan' && 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400',
    color === 'amber' && 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
    color === 'teal' && 'bg-teal-500/10 text-teal-600 dark:text-teal-400',
    color === 'rose' && 'bg-rose-500/10 text-rose-600 dark:text-rose-400',
  )

  return (
    <div className="space-y-4">
      {/* 概览 */}
      <div className="rounded-xl border border-border bg-gradient-to-br from-emerald-500/5 to-teal-500/5 p-4">
        <div className="flex items-center gap-2 mb-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 text-white">
            <Sparkles className="h-3.5 w-3.5" />
          </div>
          <span className="text-sm font-semibold">智能体优化方向分析</span>
        </div>
        <p className="text-xs text-muted-foreground">
          从 {data.summary.totalArticles} 篇资讯 + {data.summary.totalPapers} 篇论文中提取 {data.summary.totalDirections} 个优化方向
          {agentId && '，结合该智能体的记忆与做梦生成个性化建议'}
        </p>
      </div>

      {/* 一键优化 */}
      <Card className="border-emerald-500/20 bg-emerald-500/5">
        <CardContent className="p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 text-white">
                <Zap className="h-4 w-4" />
              </div>
              <div>
                <div className="text-sm font-semibold">一键优化智能体</div>
                <div className="text-[10px] text-muted-foreground">将优化方向指导注入智能体系统提示词</div>
              </div>
            </div>
            <Button
              onClick={() => setOptimizeOpen(true)}
              disabled={!agentId}
              className="bg-gradient-to-br from-emerald-500 to-teal-600 text-white"
              size="sm"
            >
              <Zap className="h-3.5 w-3.5 mr-1" />
              一键优化
            </Button>
          </div>
          {!agentId && (
            <p className="text-[10px] text-amber-600 dark:text-amber-400 mt-2">请先在顶部选择一个智能体</p>
          )}
        </CardContent>
      </Card>

      {/* 个性化建议（如果有 agentId） */}
      {data.agentAdvice && data.agentAdvice.length > 0 && (
        <Card className="border-violet-500/20 bg-violet-500/5">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold flex items-center gap-1.5">
              <Brain className="h-3.5 w-3.5 text-violet-500" />
              基于记忆的个性化建议
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {data.agentAdvice.map((a) => (
              <div key={a.direction} className="rounded-lg border border-border bg-card/50 p-2.5">
                <div className="flex items-center gap-1.5 mb-1">
                  <span className="text-xs font-semibold">{a.label}</span>
                  {a.memoryBased && <Badge className="h-3.5 text-[9px] px-1 bg-violet-500/10 text-violet-600 dark:text-violet-400 border-0">记忆匹配</Badge>}
                </div>
                <p className="text-[11px] text-muted-foreground leading-relaxed">{a.advice}</p>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* 优化方向列表 */}
      {data.directions.filter((d) => d.count > 0).map((d) => {
        const dirMeta = getOptimizationDirection(d.direction)
        return (
          <Card key={d.direction} className="overflow-hidden">
            <CardContent className="p-4 space-y-3">
              {/* 方向标题 */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className={cn(
                    'inline-flex items-center gap-0.5 rounded px-2 py-0.5 text-[10px] font-medium',
                    d.color === 'violet' && 'bg-violet-500/10 text-violet-600 dark:text-violet-400',
                    d.color === 'emerald' && 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
                    d.color === 'cyan' && 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400',
                    d.color === 'amber' && 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
                    d.color === 'teal' && 'bg-teal-500/10 text-teal-600 dark:text-teal-400',
                    d.color === 'rose' && 'bg-rose-500/10 text-rose-600 dark:text-rose-400',
                  )}>
                    <Sparkles className="h-2.5 w-2.5" />
                    {d.label}
                  </span>
                  <span className="text-[10px] text-muted-foreground">{dirMeta?.description}</span>
                </div>
                <Badge variant="outline" className="h-5 text-[9px] px-1.5">{d.count} 篇相关</Badge>
              </div>
              {/* 技术列表 */}
              <div className="flex flex-wrap gap-1">
                {d.techniques.map((t) => (
                  <span key={t} className="text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground">{t}</span>
                ))}
              </div>
              {/* 相关资讯 */}
              {d.articles.length > 0 && (
                <div className="space-y-1">
                  <span className="text-[10px] text-muted-foreground font-medium">相关资讯</span>
                  {d.articles.slice(0, 3).map((a, i) => (
                    <a key={i} href={a.url} target="_blank" rel="noopener noreferrer" className="block text-[11px] text-emerald-600 dark:text-emerald-400 hover:underline truncate">
                      · {a.title}
                    </a>
                  ))}
                </div>
              )}
              {/* 相关论文 */}
              {d.papers.length > 0 && (
                <div className="space-y-1">
                  <span className="text-[10px] text-muted-foreground font-medium">相关论文</span>
                  {d.papers.slice(0, 3).map((p, i) => (
                    <a key={i} href={p.url} target="_blank" rel="noopener noreferrer" className="block text-[11px] text-rose-600 dark:text-rose-400 hover:underline truncate">
                      · {p.title}
                    </a>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        )
      })}

      {/* 无优化方向 */}
      {data.directions.every((d) => d.count === 0) && (
        <Card className="border-dashed">
          <CardContent className="py-12 text-center">
            <Sparkles className="h-8 w-8 mx-auto text-muted-foreground/50 mb-2" />
            <p className="text-sm font-medium">暂无优化方向数据</p>
            <p className="text-xs text-muted-foreground mt-1">刷新资讯或论文后将自动分析优化方向</p>
          </CardContent>
        </Card>
      )}

      {/* 一键优化对话框 */}
      <Dialog open={optimizeOpen} onOpenChange={(open) => !optimizing && setOptimizeOpen(open)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>一键优化智能体</DialogTitle>
            <DialogDescription>选择要应用的优化方向，将注入到智能体的系统提示词中</DialogDescription>
          </DialogHeader>
          <div className="space-y-2 max-h-60 overflow-y-auto">
            {data.directions.filter((d) => d.count > 0).map((d) => (
              <label key={d.direction} className="flex items-center gap-2 p-2 rounded-lg border hover:bg-muted/50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={selectedDirections.has(d.direction)}
                  onChange={(e) => {
                    const next = new Set(selectedDirections)
                    if (e.target.checked) next.add(d.direction)
                    else next.delete(d.direction)
                    setSelectedDirections(next)
                  }}
                  className="rounded"
                />
                <span className={directionColorClass(d.color)}>{d.label}</span>
                <span className="text-[10px] text-muted-foreground">{d.count} 篇相关</span>
              </label>
            ))}
            {data.directions.filter((d) => d.count > 0).length === 0 && (
              <p className="text-xs text-muted-foreground text-center py-4">暂无可应用的优化方向</p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setOptimizeOpen(false)} disabled={optimizing}>取消</Button>
            <Button size="sm" onClick={handleOptimize} disabled={optimizing || selectedDirections.size === 0} className="bg-emerald-600 text-white">
              {optimizing ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Zap className="h-3.5 w-3.5 mr-1" />}
              应用优化
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// ---------- 统计卡片子组件 ----------
function StatCard({
  icon: Icon,
  label,
  value,
  sub,
  color,
}: {
  icon: typeof Brain
  label: string
  value: string | number
  sub: string
  color: 'emerald' | 'cyan' | 'violet' | 'amber'
}) {
  const colors = {
    emerald: { text: 'text-emerald-600 dark:text-emerald-400', bg: 'bg-emerald-500/10', bar: 'from-emerald-500 to-teal-500' },
    cyan: { text: 'text-cyan-600 dark:text-cyan-400', bg: 'bg-cyan-500/10', bar: 'from-cyan-500 to-blue-500' },
    violet: { text: 'text-violet-600 dark:text-violet-400', bg: 'bg-violet-500/10', bar: 'from-violet-500 to-purple-500' },
    amber: { text: 'text-amber-600 dark:text-amber-400', bg: 'bg-amber-500/10', bar: 'from-amber-500 to-orange-500' },
  }
  const c = colors[color]
  return (
    <Card className="relative overflow-hidden card-lift">
      <div className={cn('absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r', c.bar)} />
      <CardContent className="p-4">
        <div className="flex items-center justify-between mb-1">
          <span className="text-[10px] text-muted-foreground uppercase tracking-wide">{label}</span>
          <div className={cn('flex h-6 w-6 items-center justify-center rounded', c.bg)}>
            <Icon className={cn('h-3 w-3', c.text)} />
          </div>
        </div>
        <div className={cn('text-xl font-bold tabular-nums', c.text)}>{value}</div>
        <div className="text-[10px] text-muted-foreground mt-0.5 truncate">{sub}</div>
      </CardContent>
    </Card>
  )
}
