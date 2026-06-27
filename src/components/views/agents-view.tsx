'use client'

// 智能体管理视图：列表 / 筛选 / 新建 / 编辑 / 删除 / 启停 / 跳转对话

import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useAppStore } from '@/lib/store'
import { FALLBACK_MODEL } from '@/lib/constants'
import {
  AGENT_TYPES,
  DEFAULT_SYSTEM_PROMPTS,
  getAgentTypeInfo,
  OPTIMIZATION_DIRECTIONS,
  type AgentType,
} from '@/lib/agents'
import {
  ALL_MODELS,
  getModelInfo,
  BADGE_STYLES,
  formatPricing,
  formatContextWindow,
} from '@/lib/models'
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
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import { Slider } from '@/components/ui/slider'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState } from '@/components/ui/feedback'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { CompareView } from './compare-view'
import { MemoryView } from './memory-view'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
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
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Bot,
  Search,
  Code2,
  BarChart3,
  Sparkles,
  Network,
  Crown,
  Plus,
  MessageSquare,
  Pencil,
  Info,
  Trash2,
  Play,
  Pause,
  Thermometer,
  Activity,
  CheckCircle2,
  Cpu,
  Users,
  CheckSquare,
  X,
  Layers,
} from 'lucide-react'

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
  successRate: number
  totalRuns: number
  createdAt: string
  updatedAt: string
  _count?: { tasks: number; conversations: number }
}

// ---------- 图标映射 ----------
const TYPE_ICON_MAP: Record<string, typeof Bot> = {
  Bot,
  Search,
  Code2,
  BarChart3,
  Sparkles,
  Network,
  Crown,
}

// ---------- 状态点映射 ----------
function StatusDot({ status }: { status: string }) {
  if (status === 'active') {
    return <span className="h-2 w-2 rounded-full bg-emerald-500 pulse-ring" />
  }
  if (status === 'paused') {
    return <span className="h-2 w-2 rounded-full bg-amber-500" />
  }
  if (status === 'training') {
    return <span className="h-2 w-2 rounded-full bg-cyan-500 animate-pulse" />
  }
  return <span className="h-2 w-2 rounded-full bg-muted-foreground" />
}

const STATUS_LABEL: Record<string, string> = {
  active: '运行中',
  paused: '已暂停',
  training: '训练中',
}

// ---------- 表单数据 ----------
interface AgentForm {
  name: string
  description: string
  type: AgentType
  model: string
  temperature: number
  runtime: string
  capabilities: string
  tags: string
  systemPrompt: string
}

// 构造新建智能体表单初始值，model 取自平台配置的默认模型
function createEmptyForm(defaultModel: string): AgentForm {
  return {
    name: '',
    description: '',
    type: 'assistant',
    model: defaultModel,
    temperature: 0.7,
    runtime: 'built-in',
    capabilities: '',
    tags: '',
    systemPrompt: DEFAULT_SYSTEM_PROMPTS.assistant,
  }
}

// ====================================================
// 主视图
// ====================================================
export function AgentsView() {
  const { setView, setSelectedAgentId, setDetailAgentId } = useAppStore()

  const [agentsTab, setAgentsTab] = useState<'list' | 'compare' | 'memory'>('list')

  const [agents, setAgents] = useState<Agent[]>([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState<'all' | AgentType>('all')

  // 弹窗状态
  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<AgentForm>(() => createEmptyForm(FALLBACK_MODEL))
  // 平台配置的默认模型，挂载时从 /api/settings 读取，避免硬编码
  const [configuredDefaultModel, setConfiguredDefaultModel] = useState(FALLBACK_MODEL)

  useEffect(() => {
    fetch('/api/settings')
      .then((res) => res.json())
      .then((data) => {
        // settings API 返回结构：{ settings: { "general.defaultModel": { value } } }
        const defaultModel = data.settings?.['general.defaultModel']?.value
        if (defaultModel) {
          setConfiguredDefaultModel(defaultModel)
        }
      })
      .catch(() => {})
  }, [])
  const [saving, setSaving] = useState(false)

  // 删除确认
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)

  // 批量操作
  const [selectMode, setSelectMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [batchLoading, setBatchLoading] = useState(false)
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false)

  // 技能选择（新建和编辑模式均可用）
  interface SkillItem {
    id: string
    name: string
    description: string
    category: string
    isBuiltin: boolean
    enabled: boolean
  }
  const [allSkills, setAllSkills] = useState<SkillItem[]>([])
  const [assignedSkillIds, setAssignedSkillIds] = useState<Set<string>>(new Set())
  const [skillToggling, setSkillToggling] = useState<string | null>(null)

  // 加载所有可用技能
  useEffect(() => {
    api<{ skills: SkillItem[] }>('/api/skills')
      .then((res) => setAllSkills(res.skills || []))
      .catch(() => {})
  }, [])

  // 加载指定智能体已关联的技能
  const loadAssignedSkills = useCallback(async (agentId: string) => {
    try {
      const res = await api<{ skills: SkillItem[] }>(`/api/agents/${agentId}/skills`)
      setAssignedSkillIds(new Set((res.skills || []).map((s) => s.id)))
    } catch {
      setAssignedSkillIds(new Set())
    }
  }, [])

  // 切换技能关联
  // 编辑模式：立即调 API；新建模式：仅本地切换，保存时批量关联
  const handleToggleSkill = async (skillId: string) => {
    const next = new Set(assignedSkillIds)
    if (next.has(skillId)) {
      next.delete(skillId)
    } else {
      next.add(skillId)
    }
    setAssignedSkillIds(next)

    // 编辑模式：立即同步到后端
    if (editingId) {
      setSkillToggling(skillId)
      try {
        if (!next.has(skillId)) {
          await api(`/api/agents/${editingId}/skills?skillId=${skillId}`, { method: 'DELETE' })
        } else {
          await api(`/api/agents/${editingId}/skills`, {
            method: 'POST',
            body: JSON.stringify({ skillId }),
          })
        }
      } catch (e) {
        // 回滚
        setAssignedSkillIds(assignedSkillIds)
        toast.error('技能关联失败', { description: (e as Error).message })
      } finally {
        setSkillToggling(null)
      }
    }
  }

  // 加载数据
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

  // 过滤后的智能体
  const filtered = useMemo(() => {
    if (filter === 'all') return agents
    return agents.filter((a) => a.type === filter)
  }, [agents, filter])

  // 模型按厂商分组
  const [customModels, setCustomModels] = useState<Array<{
    id: string
    name: string
    providerName: string
  }>>([])
  const [configuredProviders, setConfiguredProviders] = useState<Record<string, boolean>>({})

  useEffect(() => {
    api<{ models: Array<{ id: string; name: string; providerName: string }> }>(
      '/api/providers/custom/models'
    )
      .then((d) => setCustomModels(d.models || []))
      .catch(() => {})
    // 加载已配置的服务商状态
    api<{ providers: Record<string, boolean> }>('/api/settings/providers')
      .then((d) => setConfiguredProviders(d.providers || {}))
      .catch(() => {})
  }, [])

  const modelGroups = useMemo(() => {
    const providers = Array.from(new Set(ALL_MODELS.map((m) => m.provider)))
    const groups = providers.map((p) => {
      const models = ALL_MODELS.filter((m) => m.provider === p)
      const first = models[0]
      // 标记该 provider 是否已配置
      const isConfigured = configuredProviders[p] === true || (p === 'zai' && (configuredProviders['zai'] === true))
      return {
        label: first.providerLabel,
        models: models as Array<{ id: string; name: string; available: boolean; badge?: string }>,
        allAvailable: models.every((m) => m.available),
        isConfigured,
      }
    }).filter(g => g.isConfigured || g.allAvailable) // 只显示已配置或标记为可用的
    // 添加自定义服务商模型组（按 providerName 分组）
    if (customModels.length > 0) {
      const customProviderNames = Array.from(new Set(customModels.map((m) => m.providerName)))
      for (const pn of customProviderNames) {
        const models = customModels.filter((m) => m.providerName === pn)
        groups.push({
          label: `自定义 · ${pn}`,
          models: models.map((m) => ({ id: m.id, name: m.name, available: true, badge: undefined })),
          allAvailable: true,
          isConfigured: true,
        })
      }
    }
    return groups
  }, [customModels, configuredProviders])

  const selectedModelInfo = getModelInfo(form.model)
  // 自定义模型没有 ModelInfo，构造一个简易展示
  const selectedCustomModel = customModels.find((m) => m.id === form.model)

  // 打开新建弹窗
  const openCreate = () => {
    setEditingId(null)
    setForm(createEmptyForm(configuredDefaultModel))
    // 默认勾选 5 个核心技能（等 allSkills 加载后匹配）
    const DEFAULT_SKILL_NAMES = ['task-planning', 'deep-research', 'summarizer', 'remember', 'code-review']
    const defaultIds = new Set(
      allSkills
        .filter((s) => DEFAULT_SKILL_NAMES.includes(s.name))
        .map((s) => s.id)
    )
    setAssignedSkillIds(defaultIds)
    setFormOpen(true)
  }

  // 打开编辑弹窗
  const openEdit = (agent: Agent) => {
    setEditingId(agent.id)
    // 合并 capabilities 和 tags（向后兼容：优先 tags，为空则用 capabilities）
    const mergedTags = agent.tags || agent.capabilities || ''
    setForm({
      name: agent.name,
      description: agent.description,
      type: agent.type as AgentType,
      model: agent.model || configuredDefaultModel,
      temperature: agent.temperature,
      runtime: (agent as Agent & { runtime?: string }).runtime || 'built-in',
      capabilities: mergedTags,
      tags: mergedTags,
      systemPrompt: agent.systemPrompt,
    })
    // 加载该智能体已关联的技能
    loadAssignedSkills(agent.id)
    setFormOpen(true)
  }

  // 表单类型切换时自动填充默认 system prompt（仅当用户未自定义时）
  const handleTypeChange = (type: AgentType) => {
    setForm((prev) => {
      // 若 systemPrompt 是某类型的默认值或为空，则同步切换为对应默认值
      const isDefault = Object.values(DEFAULT_SYSTEM_PROMPTS).includes(prev.systemPrompt)
      return {
        ...prev,
        type,
        systemPrompt: isDefault || !prev.systemPrompt ? DEFAULT_SYSTEM_PROMPTS[type] : prev.systemPrompt,
      }
    })
  }

  // 保存（新建/编辑）
  const handleSave = async () => {
    if (!form.name.trim()) {
      toast.error('请填写智能体名称')
      return
    }
    if (!form.description.trim()) {
      toast.error('请填写智能体描述')
      return
    }
    setSaving(true)
    try {
      const payload = {
        name: form.name.trim(),
        description: form.description.trim(),
        type: form.type,
        model: form.model,
        temperature: form.temperature,
        runtime: form.runtime,
        capabilities: form.capabilities.trim(),
        tags: form.tags.trim(),
        systemPrompt: form.systemPrompt.trim(),
      }
      if (editingId) {
        await api(`/api/agents/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        })
        toast.success('智能体已更新')
      } else {
        const res = await api<{ agent: { id: string } }>('/api/agents', {
          method: 'POST',
          body: JSON.stringify(payload),
        })
        // 新建后批量关联选中的技能
        const newAgentId = res.agent.id
        if (assignedSkillIds.size > 0) {
          await Promise.all(
            Array.from(assignedSkillIds).map((skillId) =>
              api(`/api/agents/${newAgentId}/skills`, {
                method: 'POST',
                body: JSON.stringify({ skillId }),
              }).catch(() => {})
            )
          )
        }
        toast.success('智能体已创建')
      }
      setFormOpen(false)
      await loadAgents()
    } catch (e) {
      toast.error('保存失败', { description: (e as Error).message })
    } finally {
      setSaving(false)
    }
  }

  // 批量操作
  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const selectAll = useCallback(() => {
    setSelectedIds(new Set(filtered.map((a) => a.id)))
  }, [filtered])

  const clearSelection = useCallback(() => {
    setSelectedIds(new Set())
  }, [])

  const exitSelectMode = useCallback(() => {
    setSelectMode(false)
    setSelectedIds(new Set())
  }, [])

  const handleBatchAction = async (action: 'activate' | 'pause' | 'delete') => {
    if (selectedIds.size === 0) return
    if (action === 'delete') {
      setBatchDeleteOpen(true)
      return
    }
    setBatchLoading(true)
    try {
      const res = await api<{ affected: number; status?: string }>('/api/agents/batch', {
        method: 'POST',
        body: JSON.stringify({ ids: Array.from(selectedIds), action }),
      })
      toast.success(`已${action === 'activate' ? '启用' : '暂停'} ${res.affected} 个智能体`)
      exitSelectMode()
      await loadAgents()
    } catch (e) {
      toast.error('批量操作失败', { description: (e as Error).message })
    } finally {
      setBatchLoading(false)
    }
  }

  const handleConfirmBatchDelete = async () => {
    setBatchLoading(true)
    try {
      const res = await api<{ affected: number }>('/api/agents/batch', {
        method: 'POST',
        body: JSON.stringify({ ids: Array.from(selectedIds), action: 'delete' }),
      })
      toast.success(`已删除 ${res.affected} 个智能体`)
      setBatchDeleteOpen(false)
      exitSelectMode()
      await loadAgents()
    } catch (e) {
      toast.error('批量删除失败', { description: (e as Error).message })
    } finally {
      setBatchLoading(false)
    }
  }

  // 切换启停
  const handleToggleStatus = async (agent: Agent) => {
    const next = agent.status === 'active' ? 'paused' : 'active'
    try {
      await api(`/api/agents/${agent.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: next }),
      })
      toast.success(`已${next === 'active' ? '启用' : '暂停'}「${agent.name}」`)
      await loadAgents()
    } catch (e) {
      toast.error('操作失败', { description: (e as Error).message })
    }
  }

  // 删除
  const handleConfirmDelete = async () => {
    if (!deleteId) return
    setDeleting(true)
    try {
      await api(`/api/agents/${deleteId}`, { method: 'DELETE' })
      toast.success('智能体已删除')
      setDeleteId(null)
      await loadAgents()
    } catch (e) {
      toast.error('删除失败', { description: (e as Error).message })
    } finally {
      setDeleting(false)
    }
  }

  // 跳转到对话视图
  const goToChat = (agent: Agent) => {
    setSelectedAgentId(agent.id)
    setView('chat')
  }

  // ---------- 渲染：筛选标签 ----------
  const filterTabs: { key: 'all' | AgentType; label: string; count: number }[] = [
    { key: 'all', label: '全部', count: agents.length },
    ...AGENT_TYPES.map((t) => ({
      key: t.type,
      label: t.label,
      count: agents.filter((a) => a.type === t.type).length,
    })),
  ]

  // ---------- 渲染：加载骨架 ----------
  if (loading) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <Skeleton className="h-9 w-48" />
          <Skeleton className="h-9 w-28" />
        </div>
        <div className="flex flex-wrap gap-2">
          {Array.from({ length: 7 }).map((_, i) => (
            <Skeleton key={i} className="h-7 w-20" />
          ))}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <Card key={i} className="overflow-hidden">
              <CardHeader>
                <Skeleton className="h-5 w-32" />
                <Skeleton className="h-3 w-48 mt-1" />
              </CardHeader>
              <CardContent className="space-y-3">
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-8 w-full" />
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* 顶部标题区 */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <h2 className="text-2xl font-bold tracking-tight">智能体管理</h2>
            <Badge variant="outline" className="font-mono text-[10px]">
              {agents.length}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            创建、配置和编排你的 AI 智能体，每种类型都有专属能力与默认系统提示词。
          </p>
        </div>
        <div className="flex items-center gap-2">
          {agents.length > 0 && (
            <Button
              variant={selectMode ? 'default' : 'outline'}
              onClick={() => selectMode ? exitSelectMode() : setSelectMode(true)}
              className={selectMode ? 'bg-emerald-600 hover:bg-emerald-700 text-white' : ''}
            >
              {selectMode ? <X className="h-4 w-4 mr-1.5" /> : <Layers className="h-4 w-4 mr-1.5" />}
              {selectMode ? '退出批量' : '批量操作'}
            </Button>
          )}
          <Button
            onClick={openCreate}
            className="bg-gradient-to-br from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white"
          >
            <Plus className="h-4 w-4 mr-1.5" />
            新建智能体
          </Button>
        </div>
      </div>

      {/* 子标签切换：智能体列表 / 对比 / 记忆 */}
      <Tabs value={agentsTab} onValueChange={(v) => setAgentsTab(v as 'list' | 'compare' | 'memory')}>
        <TabsList>
          <TabsTrigger value="list">智能体列表</TabsTrigger>
          <TabsTrigger value="compare">智能体对比</TabsTrigger>
          <TabsTrigger value="memory">记忆与做梦</TabsTrigger>
        </TabsList>

      <TabsContent value="list" className="space-y-6">
      {/* 类型筛选标签 */}
      <div className="flex flex-wrap items-center gap-2">
        {filterTabs.map((tab) => {
          const active = filter === tab.key
          const info = tab.key !== 'all' ? getAgentTypeInfo(tab.key) : null
          return (
            <button
              key={tab.key}
              onClick={() => setFilter(tab.key)}
              className={cn(
                'group inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-all',
                active
                  ? 'border-transparent bg-primary text-primary-foreground shadow-sm'
                  : 'border-border bg-card/50 text-muted-foreground hover:border-emerald-500/40 hover:text-foreground'
              )}
            >
              {info && (
                <span
                  className={cn(
                    'h-1.5 w-1.5 rounded-full bg-gradient-to-br',
                    info.gradient,
                    active && 'opacity-90'
                  )}
                />
              )}
              {tab.label}
              <span
                className={cn(
                  'ml-0.5 rounded-full px-1.5 text-[10px] tabular-nums',
                  active ? 'bg-primary-foreground/20' : 'bg-muted text-muted-foreground'
                )}
              >
                {tab.count}
              </span>
            </button>
          )
        })}
      </div>

      {/* 智能体卡片网格 / 空状态 */}
      {filtered.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="py-0">
            <EmptyState
              icon={<Bot className="h-8 w-8" />}
              title={filter === 'all' ? '暂无智能体' : '该类型暂无智能体'}
              description={
                filter === 'all'
                  ? '点击下方按钮，配置类型、温度与系统提示词，快速启动你的 AI 工作流。'
                  : '切换到「全部」筛选查看所有智能体，或新建一个该类型的智能体。'
              }
              action={
                <Button
                  onClick={openCreate}
                  className="bg-gradient-to-br from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white focus-visible:ring-2 focus-visible:ring-emerald-500/40"
                >
                  <Plus className="h-4 w-4 mr-1.5" />
                  新建第一个智能体
                </Button>
              }
            />
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((agent, idx) => (
            <div key={agent.id} className="stagger-in" style={{ animationDelay: `${Math.min(idx * 50, 400)}ms` }}>
            <AgentCard
              agent={agent}
              selectMode={selectMode}
              selected={selectedIds.has(agent.id)}
              onSelect={() => toggleSelect(agent.id)}
              onChat={() => goToChat(agent)}
              onEdit={() => openEdit(agent)}
              onDetail={() => setDetailAgentId(agent.id)}
              onDelete={() => setDeleteId(agent.id)}
              onToggle={() => handleToggleStatus(agent)}
            />
            </div>
          ))}
        </div>
      )}

      {/* 批量操作浮动工具栏 */}
      {selectMode && (
        <div className="fixed bottom-6 left-1/2 z-40 -translate-x-1/2 animate-in fade-in slide-in-from-bottom-4 duration-300">
          <div className="flex items-center gap-2 rounded-2xl border border-border bg-background/95 px-3 py-2 shadow-2xl backdrop-blur-xl">
            <div className="flex items-center gap-2 pl-1 pr-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                <CheckSquare className="h-4 w-4" />
              </div>
              <div className="text-sm">
                <span className="font-semibold tabular-nums">{selectedIds.size}</span>
                <span className="text-muted-foreground"> / {filtered.length} 已选</span>
              </div>
            </div>
            <div className="h-6 w-px bg-border" />
            <Button
              variant="ghost"
              size="sm"
              className="h-8 text-xs"
              onClick={selectedIds.size === filtered.length ? clearSelection : selectAll}
              disabled={filtered.length === 0}
            >
              {selectedIds.size === filtered.length ? '取消全选' : '全选'}
            </Button>
            <div className="h-6 w-px bg-border" />
            <Button
              variant="ghost"
              size="sm"
              className="h-8 gap-1.5 text-xs text-emerald-600 hover:bg-emerald-500/10 dark:text-emerald-400"
              onClick={() => handleBatchAction('activate')}
              disabled={selectedIds.size === 0 || batchLoading}
            >
              <Play className="h-3.5 w-3.5" />
              批量启用
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 gap-1.5 text-xs text-amber-600 hover:bg-amber-500/10 dark:text-amber-400"
              onClick={() => handleBatchAction('pause')}
              disabled={selectedIds.size === 0 || batchLoading}
            >
              <Pause className="h-3.5 w-3.5" />
              批量暂停
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 gap-1.5 text-xs text-rose-600 hover:bg-rose-500/10 dark:text-rose-400"
              onClick={() => handleBatchAction('delete')}
              disabled={selectedIds.size === 0 || batchLoading}
            >
              <Trash2 className="h-3.5 w-3.5" />
              批量删除
            </Button>
            <div className="h-6 w-px bg-border" />
            <Button
              variant="ghost"
              size="sm"
              className="h-8 text-xs"
              onClick={exitSelectMode}
            >
              <X className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      )}
      </TabsContent>

      {/* 智能体对比标签 */}
      <TabsContent value="compare">
        <CompareView />
      </TabsContent>

      {/* 记忆与做梦标签 */}
      <TabsContent value="memory">
        <MemoryView />
      </TabsContent>
      </Tabs>

      {/* 批量删除确认 */}
      <AlertDialog open={batchDeleteOpen} onOpenChange={setBatchDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认批量删除 {selectedIds.size} 个智能体？</AlertDialogTitle>
            <AlertDialogDescription>
              此操作将永久删除选中的 {selectedIds.size} 个智能体及其所有关联的会话、任务和运行记录，且不可恢复。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={batchLoading}>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmBatchDelete}
              disabled={batchLoading}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              {batchLoading ? '删除中…' : `确认删除 ${selectedIds.size} 个`}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 新建/编辑 弹窗 */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-hidden flex flex-col gap-4">
          <DialogHeader className="shrink-0">
            <DialogTitle>{editingId ? '编辑智能体' : '新建智能体'}</DialogTitle>
            <DialogDescription>
              {editingId
                ? '修改智能体配置，保存后即时生效。'
                : '选择类型并填写基本信息，系统会自动生成默认提示词。'}
            </DialogDescription>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto pr-1 -mr-1 min-h-0">
            <div className="space-y-4">
              {/* 名称 */}
              <div className="space-y-1.5">
                <Label htmlFor="agent-name">名称</Label>
                <Input
                  id="agent-name"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="例如：Atlas / Scholar / Forge"
                  maxLength={40}
                />
              </div>

              {/* 描述 */}
              <div className="space-y-1.5">
                <Label htmlFor="agent-desc">描述</Label>
                <Textarea
                  id="agent-desc"
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="一句话介绍这个智能体的用途"
                  rows={2}
                  maxLength={200}
                />
              </div>

              {/* 类型 + 温度 */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label>类型</Label>
                  <Select value={form.type} onValueChange={handleTypeChange}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {AGENT_TYPES.map((t) => {
                        const Icon = TYPE_ICON_MAP[t.icon] ?? Bot
                        return (
                          <SelectItem key={t.type} value={t.type}>
                            <span className="inline-flex items-center gap-2">
                              <Icon className="h-3.5 w-3.5" />
                              {t.label}
                            </span>
                          </SelectItem>
                        )
                      })}
                    </SelectContent>
                  </Select>
                  <p className="text-[11px] text-muted-foreground">
                    {getAgentTypeInfo(form.type).description}
                  </p>
                </div>

                {/* 模型选择 */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label className="flex items-center gap-1.5">
                      <Cpu className="h-3.5 w-3.5" />
                      模型
                    </Label>
                    {selectedModelInfo && (
                      <Badge variant="outline" className="h-4 text-[10px] px-1.5 font-normal">
                        {selectedModelInfo.providerLabel}
                      </Badge>
                    )}
                    {!selectedModelInfo && selectedCustomModel && (
                      <Badge variant="outline" className="h-4 text-[10px] px-1.5 font-normal border-violet-500/30 text-violet-600 dark:text-violet-400">
                        {selectedCustomModel.providerName}
                      </Badge>
                    )}
                  </div>
                  <Select value={form.model} onValueChange={(v) => setForm({ ...form, model: v })}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="max-h-72">
                      {modelGroups.map((group) => (
                        <SelectGroup key={group.label}>
                          <SelectLabel className="text-[11px] text-muted-foreground">
                            {group.label}
                            {!group.allAvailable && (
                              <span className="ml-1 text-[10px] text-amber-500">（部分需配置 Key）</span>
                            )}
                          </SelectLabel>
                          {group.models.map((m) => {
                            const mInfo = getModelInfo(m.id)
                            // 模型禁用条件：模型不可用 且 对应服务商未配置 API Key
                            // 后端 streamChatCompletion 会检测 apiKey 并给出错误提示
                            return (
                              <SelectItem key={m.id} value={m.id} disabled={!m.available && !group.isConfigured}>
                                <span className="flex items-center gap-2">
                                  <span className="font-medium">{m.name}</span>
                                  {mInfo?.badge && (
                                    <span className={cn('text-[9px] px-1 rounded', BADGE_STYLES[mInfo.badge].className)}>
                                      {BADGE_STYLES[mInfo.badge].label}
                                    </span>
                                  )}
                                  {mInfo && (
                                    <span className="text-[10px] text-muted-foreground">
                                      {formatContextWindow(mInfo.contextWindow)}
                                    </span>
                                  )}
                                  {!m.available && (
                                    <span className="text-[10px] text-amber-500">需配置</span>
                                  )}
                                </span>
                              </SelectItem>
                            )
                          })}
                        </SelectGroup>
                      ))}
                    </SelectContent>
                  </Select>
                  {selectedModelInfo && (
                    <div className="rounded-md border border-border bg-muted/30 p-2 space-y-1">
                      <p className="text-[11px] text-muted-foreground">{selectedModelInfo.description}</p>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-muted-foreground">
                        <span>上下文 <span className="font-mono text-foreground">{formatContextWindow(selectedModelInfo.contextWindow)}</span></span>
                        <span>最大输出 <span className="font-mono text-foreground">{formatContextWindow(selectedModelInfo.maxOutput)}</span></span>
                        <span>价格 <span className="font-mono text-foreground">{formatPricing(selectedModelInfo.pricing)}</span></span>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {selectedModelInfo.capabilities.map((c) => (
                          <span key={c} className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                            {c}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                  {!selectedModelInfo && selectedCustomModel && (
                    <div className="rounded-md border border-violet-500/30 bg-violet-500/5 p-2 space-y-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] font-medium text-violet-600 dark:text-violet-400">
                          {selectedCustomModel.name}
                        </span>
                        <Badge variant="outline" className="h-4 text-[9px] px-1.5 font-normal border-violet-500/30 text-violet-600 dark:text-violet-400">
                          自定义服务商
                        </Badge>
                      </div>
                      <p className="text-[10px] text-muted-foreground font-mono truncate">
                        来源：{selectedCustomModel.providerName}
                      </p>
                      <p className="text-[10px] text-muted-foreground font-mono truncate">
                        模型 ID：{selectedCustomModel.id}
                      </p>
                    </div>
                  )}
                </div>

                {/* 运行时选择（仅保留可用选项，避免迷惑） */}
                <div className="space-y-1.5">
                  <Label className="flex items-center gap-1.5">
                    <Cpu className="h-3.5 w-3.5" />
                    运行时
                  </Label>
                  <Select value={form.runtime} onValueChange={(v) => setForm({ ...form, runtime: v })}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectLabel className="text-[11px] text-muted-foreground">运行时（Runtime）</SelectLabel>
                        <SelectItem value="built-in">
                          <span className="flex items-center gap-2">
                            <span className="font-medium">内置运行时</span>
                            <span className="text-[10px] text-muted-foreground">通用 OpenAI 兼容</span>
                          </span>
                        </SelectItem>
                        <SelectItem value="hermes">
                          <span className="flex items-center gap-2">
                            <span className="font-medium">Hermes Agent</span>
                            <span className="text-[10px] text-emerald-600 dark:text-emerald-400">SDK 内置</span>
                          </span>
                        </SelectItem>
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                  <p className="text-[11px] text-muted-foreground">
                    {form.runtime === 'built-in' && '通用 OpenAI 兼容 LLM 运行时，支持任意 OpenAI 兼容模型（GLM/GPT/Claude/DeepSeek 等），需在设置中配置 API Key'}
                    {form.runtime === 'hermes' && 'Hermes Agent（SDK 内置），进程内调用 LLM，支持技能学习/记忆/工具/自改进，无需安装 CLI'}
                  </p>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label className="flex items-center gap-1.5">
                      <Thermometer className="h-3.5 w-3.5" />
                      温度参数
                    </Label>
                    <span className="text-xs font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                      {form.temperature.toFixed(2)}
                    </span>
                  </div>
                  <Slider
                    min={0}
                    max={2}
                    step={0.05}
                    value={[form.temperature]}
                    onValueChange={(v) => setForm({ ...form, temperature: v[0] ?? 0.7 })}
                    className="py-2"
                  />
                  <div className="flex justify-between text-[10px] text-muted-foreground">
                    <span>精确 0.0</span>
                    <span>平衡 1.0</span>
                    <span>发散 2.0</span>
                  </div>
                </div>
              </div>

              {/* 标签（合并原"能力标签"和"业务标签"，避免迷惑） */}
              <div className="space-y-1.5">
                <Label htmlFor="agent-tags">标签</Label>
                <Input
                  id="agent-tags"
                  value={form.tags}
                  onChange={(e) => setForm({ ...form, tags: e.target.value, capabilities: e.target.value })}
                  placeholder="如：代码生成,代码审查,研发,后端"
                />
                {form.tags.trim() && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {form.tags
                      .split(/[,，]/)
                      .map((s) => s.trim())
                      .filter(Boolean)
                      .map((c, i) => (
                        <Badge
                          key={i}
                          variant="secondary"
                          className="text-[10px] bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                        >
                          {c}
                        </Badge>
                      ))}
                  </div>
                )}
              </div>

              {/* 系统提示词 */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="agent-prompt">系统提示词</Label>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 text-[11px] text-emerald-600 dark:text-emerald-400"
                    onClick={() =>
                      setForm({ ...form, systemPrompt: DEFAULT_SYSTEM_PROMPTS[form.type] })
                    }
                  >
                    重置为默认
                  </Button>
                </div>
                <Textarea
                  id="agent-prompt"
                  value={form.systemPrompt}
                  onChange={(e) => setForm({ ...form, systemPrompt: e.target.value })}
                  rows={5}
                  className="font-mono text-xs resize-none"
                  placeholder="定义智能体的角色、风格与约束"
                />
              </div>

              {/* 已应用的优化方向（从 systemPrompt 解析，只读展示） */}
              {(() => {
                // 从 systemPrompt 中解析已应用的优化方向
                const appliedDirs = OPTIMIZATION_DIRECTIONS.filter((d) =>
                  form.systemPrompt.includes(`## 优化方向：${d.label}`)
                )
                if (appliedDirs.length === 0) return null
                return (
                  <div className="space-y-1.5">
                    <Label className="flex items-center gap-1.5">
                      <Sparkles className="h-3.5 w-3.5" />
                      已应用优化方向
                      <Badge variant="outline" className="h-4 text-[10px] px-1.5 font-normal">{appliedDirs.length} 个</Badge>
                    </Label>
                    <div className="flex flex-wrap gap-1.5">
                      {appliedDirs.map((d) => (
                        <Badge key={d.key} variant="outline" className={cn('h-5 text-[10px] px-2', d.color)}>
                          {d.label}
                        </Badge>
                      ))}
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      可在「记忆与做梦」视图的一键优化功能中调整优化方向
                    </p>
                  </div>
                )
              })()}

              {/* 技能选择（新建和编辑模式均可用） */}
              {(
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label className="flex items-center gap-1.5">
                      <Layers className="h-3.5 w-3.5" />
                      技能配置
                    </Label>
                    <Badge variant="outline" className="h-4 text-[10px] px-1.5 font-normal">
                      已选 {assignedSkillIds.size} / {allSkills.length}
                    </Badge>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    为智能体关联技能，关联后技能内容会注入到运行时上下文。未关联则默认加载所有启用技能。
                  </p>
                  {allSkills.length === 0 ? (
                    <div className="rounded-md border border-dashed border-border p-3 text-center text-[11px] text-muted-foreground">
                      暂无可用技能，请先初始化内置技能
                    </div>
                  ) : (
                    <div className="max-h-48 overflow-y-auto rounded-md border border-border divide-y divide-border">
                      {allSkills.map((skill) => {
                        const checked = assignedSkillIds.has(skill.id)
                        const toggling = skillToggling === skill.id
                        return (
                          <label
                            key={skill.id}
                            className={cn(
                              'flex items-start gap-2 p-2 cursor-pointer transition-colors',
                              checked ? 'bg-emerald-500/5' : 'hover:bg-muted/50',
                              toggling && 'opacity-60 pointer-events-none'
                            )}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => handleToggleSkill(skill.id)}
                              className="mt-0.5 rounded border-input"
                              disabled={toggling}
                            />
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="text-xs font-medium truncate">{skill.name}</span>
                                {skill.isBuiltin && (
                                  <Badge className="h-3.5 text-[9px] px-1 bg-violet-500/10 text-violet-600 dark:text-violet-400 border-0">
                                    内置
                                  </Badge>
                                )}
                                {!skill.enabled && (
                                  <Badge className="h-3.5 text-[9px] px-1 bg-muted text-muted-foreground border-0">
                                    已禁用
                                  </Badge>
                                )}
                              </div>
                              {skill.description && (
                                <p className="text-[10px] text-muted-foreground line-clamp-1 mt-0.5">
                                  {skill.description}
                                </p>
                              )}
                            </div>
                          </label>
                        )
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          <DialogFooter className="border-t pt-4 shrink-0">
            <Button variant="outline" onClick={() => setFormOpen(false)} disabled={saving}>
              取消
            </Button>
            <Button
              onClick={handleSave}
              disabled={saving}
              className="bg-gradient-to-br from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white"
            >
              {saving ? (
                <>
                  <span className="h-3 w-3 rounded-full border-2 border-white border-t-transparent animate-spin mr-1.5" />
                  保存中
                </>
              ) : (
                <>{editingId ? '保存修改' : '创建智能体'}</>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 删除确认 */}
      <AlertDialog open={!!deleteId} onOpenChange={(o) => !o && setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认删除该智能体？</AlertDialogTitle>
            <AlertDialogDescription>
              此操作不可恢复。删除后，关联的会话与运行记录将保留但失去智能体引用。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmDelete}
              disabled={deleting}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              {deleting ? '删除中…' : '确认删除'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

// ====================================================
// 单个智能体卡片
// ====================================================
function AgentCard({
  agent,
  selectMode = false,
  selected = false,
  onSelect,
  onChat,
  onEdit,
  onDetail,
  onDelete,
  onToggle,
}: {
  agent: Agent
  selectMode?: boolean
  selected?: boolean
  onSelect?: () => void
  onChat: () => void
  onEdit: () => void
  onDetail: () => void
  onDelete: () => void
  onToggle: () => void
}) {
  const info = getAgentTypeInfo(agent.type)
  const Icon = TYPE_ICON_MAP[info.icon] ?? Bot
  const caps = agent.capabilities
    .split(/[,，]/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 4)

  return (
    <Card
      className={cn(
        'group relative overflow-hidden transition-all',
        selectMode && selected
          ? 'border-emerald-500 ring-2 ring-emerald-500/30 shadow-lg'
          : selectMode
            ? 'hover:border-emerald-500/40 cursor-pointer'
            : 'hover:border-emerald-500/40 hover:shadow-lg'
      )}
      onClick={selectMode ? onSelect : undefined}
    >
      {/* 批量选择复选框 */}
      {selectMode && (
        <div className="absolute right-3 top-3 z-10">
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onSelect?.() }}
            className={cn(
              'flex h-6 w-6 items-center justify-center rounded-md border-2 transition-all outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40',
              selected
                ? 'border-emerald-500 bg-emerald-500 text-white'
                : 'border-border bg-background/80 text-transparent hover:border-emerald-500/60'
            )}
            aria-label={selected ? `取消选择 ${agent.name}` : `选择 ${agent.name}`}
            aria-pressed={selected}
          >
            <CheckCircle2 className="h-4 w-4" />
          </button>
        </div>
      )}
      {/* 装饰光晕 */}
      <div
        className={cn(
          'pointer-events-none absolute -right-10 -top-10 h-28 w-28 rounded-full bg-gradient-to-br opacity-10 blur-2xl transition-opacity group-hover:opacity-25',
          info.gradient
        )}
      />

      <CardHeader className="pb-3">
        <div className="flex items-start gap-3">
          {/* 头像 */}
          <div
            className={cn(
              'relative flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-sm',
              info.gradient
            )}
          >
            <Icon className="h-6 w-6" />
            <span className="absolute -bottom-0.5 -right-0.5">
              <StatusDot status={agent.status} />
            </span>
          </div>

          {/* 名称 + 徽章 */}
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h3
                className="text-sm font-semibold truncate cursor-pointer hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors"
                onClick={onDetail}
                title="点击查看详情"
              >
                {agent.name}
              </h3>
              <Badge variant="outline" className="h-4 text-[10px] px-1.5 font-normal">
                {info.label}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground line-clamp-2">{agent.description}</p>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-3">
        {/* 能力标签 */}
        {caps.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {caps.map((c, i) => (
              <Badge
                key={i}
                variant="secondary"
                className="text-[10px] bg-muted/60 font-normal"
              >
                {c}
              </Badge>
            ))}
          </div>
        )}

        {/* 统计 */}
        <div className="grid grid-cols-3 gap-2 rounded-lg bg-muted/40 p-2.5">
          <div className="space-y-0.5 text-center">
            <div className="flex items-center justify-center gap-1 text-[10px] text-muted-foreground">
              <Activity className="h-2.5 w-2.5" />
              运行
            </div>
            <div className="text-sm font-semibold tabular-nums">{agent.totalRuns}</div>
          </div>
          <div className="space-y-0.5 text-center border-x border-border/60">
            <div className="flex items-center justify-center gap-1 text-[10px] text-muted-foreground">
              <CheckCircle2 className="h-2.5 w-2.5" />
              成功率
            </div>
            <div className="text-sm font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
              {agent.successRate.toFixed(1)}%
            </div>
          </div>
          <div className="space-y-0.5 text-center">
            <div className="flex items-center justify-center gap-1 text-[10px] text-muted-foreground">
              <Thermometer className="h-2.5 w-2.5" />
              温度
            </div>
            <div className="text-sm font-semibold tabular-nums">{agent.temperature.toFixed(2)}</div>
          </div>
        </div>

        {/* 成功率进度条 */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[10px] text-muted-foreground">
            <span>近期表现</span>
            <span className="tabular-nums">{agent.successRate.toFixed(1)}%</span>
          </div>
          <Progress
            value={agent.successRate}
            className="h-1.5"
          />
        </div>

        {/* 关联计数 */}
        {agent._count && (
          <div className="flex items-center gap-3 text-[10px] text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <MessageSquare className="h-2.5 w-2.5" />
              {agent._count.conversations ?? 0} 会话
            </span>
            <span className="inline-flex items-center gap-1">
              <Cpu className="h-2.5 w-2.5" />
              {agent._count.tasks ?? 0} 任务
            </span>
            <span className="ml-auto inline-flex items-center gap-1">
              <StatusDot status={agent.status} />
              {STATUS_LABEL[agent.status] ?? agent.status}
            </span>
          </div>
        )}

        {/* 操作按钮 */}
        <div className="flex items-center gap-1.5 pt-1">
          <Button
            size="sm"
            onClick={onChat}
            className="h-8 flex-1 bg-gradient-to-br from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white focus-visible:ring-2 focus-visible:ring-emerald-500/40"
            aria-label={`与 ${agent.name} 对话`}
          >
            <MessageSquare className="h-3.5 w-3.5 mr-1" />
            对话
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-8 w-8 p-0 focus-visible:ring-2 focus-visible:ring-emerald-500/40"
            onClick={onEdit}
            title="编辑"
            aria-label={`编辑智能体 ${agent.name}`}
          >
            <Pencil className="h-3.5 w-3.5" />
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-8 w-8 p-0 focus-visible:ring-2 focus-visible:ring-emerald-500/40"
            onClick={onDetail}
            title="详情"
            aria-label={`查看智能体 ${agent.name} 详情`}
          >
            <Info className="h-3.5 w-3.5" />
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-8 w-8 p-0 focus-visible:ring-2 focus-visible:ring-emerald-500/40"
            onClick={onToggle}
            title={agent.status === 'active' ? '暂停' : '启用'}
            aria-label={agent.status === 'active' ? `暂停智能体 ${agent.name}` : `启用智能体 ${agent.name}`}
          >
            {agent.status === 'active' ? (
              <Pause className="h-3.5 w-3.5" />
            ) : (
              <Play className="h-3.5 w-3.5" />
            )}
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-8 w-8 p-0 text-destructive hover:bg-destructive hover:text-destructive-foreground focus-visible:ring-2 focus-visible:ring-destructive/40"
            onClick={onDelete}
            aria-label={`删除智能体 ${agent.name}`}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

// 导出图标映射，便于其他视图复用
export { TYPE_ICON_MAP }
