'use client'

// Skill 市场视图：技能管理 + MCP 配置
// 支持从 API 加载已安装技能、上传技能定义文件、从目录安装技能
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Progress } from '@/components/ui/progress'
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
  Sparkles,
  Plus,
  Trash2,
  Plug,
  Search,
  Globe,
  Brain,
  Code2,
  FileText,
  Database,
  Zap,
  Upload,
  UploadCloud,
  Package,
  CheckCircle2,
  Loader2,
  FileCode,
} from 'lucide-react'

// ----------------------------------------------------
// 类型定义
// ----------------------------------------------------

/** 已安装技能（对应 DB Skill 模型） */
interface Skill {
  id: string
  name: string
  description: string
  content: string
  tools: string[]
  tags: string[]
  category: string
  enabled: boolean
  isBuiltin: boolean
  version: string
}

/** 技能目录中的技能定义 */
interface CatalogSkill {
  id: string
  name: string
  displayName: string
  description: string
  category: string
  priority: 'core' | 'recommended' | 'optional'
  source: 'builtin' | 'community' | 'scale-os'
  author?: string
  stars?: number
  tags: string[]
  trigger?: string
  installCommand?: string
  capabilities: string[]
  enabled?: boolean
}

// ----------------------------------------------------
// 分类图标与颜色映射
// ----------------------------------------------------

const CATEGORY_ICON_MAP: Record<string, typeof Globe> = {
  // skills.ts 分类
  general: Globe,
  coding: Code2,
  research: Search,
  creative: Sparkles,
  productivity: Zap,
  // skills-catalog.ts 分类
  'dev-lifecycle': Code2,
  'quality-security': CheckCircle2,
  'tools-platform': Zap,
  'creative-media': FileText,
  knowledge: Brain,
  'role-preset': Package,
  // 兼容旧 PRESET 分类
  '资讯': Globe,
  '工具': Zap,
  '记忆': Brain,
  '检索': Database,
  '编排': Zap,
}

const CATEGORY_COLORS: Record<string, string> = {
  general: 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400',
  coding: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  research: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
  creative: 'bg-violet-500/10 text-violet-600 dark:text-violet-400',
  productivity: 'bg-teal-500/10 text-teal-600 dark:text-teal-400',
  'dev-lifecycle': 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  'quality-security': 'bg-rose-500/10 text-rose-600 dark:text-rose-400',
  'tools-platform': 'bg-teal-500/10 text-teal-600 dark:text-teal-400',
  'creative-media': 'bg-violet-500/10 text-violet-600 dark:text-violet-400',
  knowledge: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
  'role-preset': 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400',
}

const PRIORITY_LABEL: Record<string, string> = {
  core: '核心',
  recommended: '推荐',
  optional: '可选',
}

const PRIORITY_COLOR: Record<string, string> = {
  core: 'bg-rose-500/10 text-rose-600 dark:text-rose-400',
  recommended: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
  optional: 'bg-muted text-muted-foreground',
}

// ----------------------------------------------------
// 上传辅助函数
// ----------------------------------------------------

/** 从 cookie 读取 CSRF token */
function getCsrfToken(): string | null {
  if (typeof document === 'undefined') return null
  const match = document.cookie.match(
    /(?:^|; )t-agent-csrf=([^;]*)/,
  )
  return match ? decodeURIComponent(match[1]) : null
}

/**
 * 上传技能定义文件
 * 使用 fetch 直接发送 FormData（api() 会强制设置 Content-Type: application/json，不适用于 multipart）
 */
async function uploadSkillFile(file: File, onProgress?: (percent: number) => void): Promise<Skill> {
  const formData = new FormData()
  formData.append('file', file)

  const headers: Record<string, string> = {}
  const csrfToken = getCsrfToken()
  if (csrfToken) headers['X-CSRF-Token'] = csrfToken

  // 模拟上传进度（fetch 无法直接获取上传进度，使用定时器模拟）
  let progressTimer: ReturnType<typeof setInterval> | null = null
  if (onProgress) {
    let percent = 0
    onProgress(0)
    progressTimer = setInterval(() => {
      percent = Math.min(percent + Math.random() * 15, 90)
      onProgress(Math.round(percent))
    }, 200)
  }

  try {
    const res = await fetch('/api/skills/upload', {
      method: 'POST',
      headers,
      body: formData,
    })

    if (progressTimer) clearInterval(progressTimer)
    if (onProgress) onProgress(100)

    if (res.status === 401) {
      throw new Error('未登录或会话已过期')
    }
    if (res.status === 429) {
      throw new Error('请求过于频繁，请稍后再试')
    }
    if (!res.ok) {
      const txt = await res.text()
      try {
        const data = JSON.parse(txt)
        throw new Error(data.error || `上传失败 (${res.status})`)
      } catch {
        throw new Error(txt || `上传失败 (${res.status})`)
      }
    }
    const data = await res.json()
    return data.skill as Skill
  } catch (e) {
    if (progressTimer) clearInterval(progressTimer)
    throw e
  }
}

// ====================================================
// 主视图
// ====================================================
export function SkillsView() {
  const [tab, setTab] = useState<'skills' | 'mcp'>('skills')

  // ---------- 已安装技能状态 ----------
  const [skills, setSkills] = useState<Skill[]>([])
  const [loadingSkills, setLoadingSkills] = useState(true)
  const [skillSearch, setSkillSearch] = useState('')

  // ---------- 目录状态 ----------
  const [catalog, setCatalog] = useState<CatalogSkill[]>([])
  const [loadingCatalog, setLoadingCatalog] = useState(false)
  const [catalogOpen, setCatalogOpen] = useState(false)
  const [installingId, setInstallingId] = useState<string | null>(null)

  // ---------- 上传状态 ----------
  const [uploadOpen, setUploadOpen] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState(0)
  const [dragOver, setDragOver] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // ---------- 删除确认 ----------
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)

  // ---------- MCP 状态（调用真实 API 持久化） ----------
  const [mcpServers, setMcpServers] = useState<Array<{ id: string; name: string; url: string; command: string; enabled: boolean }>>([])
  const [newMcp, setNewMcp] = useState({ name: '', url: '', command: '' })
  const [mcpLoading, setMcpLoading] = useState(false)

  // ----------------------------------------------------
  // 数据加载
  // ----------------------------------------------------

  const loadSkills = useCallback(async () => {
    setLoadingSkills(true)
    try {
      const res = await api<{ skills: Skill[] }>('/api/skills')
      // 防御性处理：确保 tags/tools 总是数组（兼容旧数据）
      const safe = (res.skills || []).map((s) => ({
        ...s,
        tags: Array.isArray(s.tags) ? s.tags : [],
        tools: Array.isArray(s.tools) ? s.tools : [],
      }))
      setSkills(safe)
    } catch (e) {
      toast.error('加载技能失败', { description: (e as Error).message })
    } finally {
      setLoadingSkills(false)
    }
  }, [])

  const loadCatalog = useCallback(async () => {
    setLoadingCatalog(true)
    try {
      const res = await api<{ skills: CatalogSkill[] }>('/api/skills/catalog')
      setCatalog(res.skills)
    } catch (e) {
      toast.error('加载技能目录失败', { description: (e as Error).message })
    } finally {
      setLoadingCatalog(false)
    }
  }, [])

  useEffect(() => {
    loadSkills()
  }, [loadSkills])

  // ----------------------------------------------------
  // 技能操作
  // ----------------------------------------------------

  // 切换启用/禁用
  const toggleSkill = async (skill: Skill) => {
    const next = !skill.enabled
    // 乐观更新
    setSkills((prev) =>
      prev.map((s) => (s.id === skill.id ? { ...s, enabled: next } : s)),
    )
    try {
      await api(`/api/skills/${skill.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ enabled: next }),
      })
      toast.success(next ? `已启用「${skill.name}」` : `已禁用「${skill.name}」`)
    } catch (e) {
      // 回滚
      setSkills((prev) =>
        prev.map((s) => (s.id === skill.id ? { ...s, enabled: skill.enabled } : s)),
      )
      toast.error('操作失败', { description: (e as Error).message })
    }
  }

  // 删除技能
  const confirmDelete = async () => {
    if (!deleteId) return
    setDeleting(true)
    try {
      await api(`/api/skills/${deleteId}`, { method: 'DELETE' })
      setSkills((prev) => prev.filter((s) => s.id !== deleteId))
      toast.success('技能已删除')
      setDeleteId(null)
    } catch (e) {
      toast.error('删除失败', { description: (e as Error).message })
    } finally {
      setDeleting(false)
    }
  }

  // ----------------------------------------------------
  // 上传处理
  // ----------------------------------------------------

  const handleUpload = async (file: File) => {
    setUploading(true)
    setUploadProgress(0)
    try {
      const skill = await uploadSkillFile(file, setUploadProgress)
      toast.success(`技能「${skill.name}」上传成功`)
      setSkills((prev) => [...prev, skill])
      setUploadOpen(false)
      setUploadProgress(0)
    } catch (e) {
      toast.error('上传失败', { description: (e as Error).message })
    } finally {
      setUploading(false)
    }
  }

  // 文件选择处理
  const handleFileSelect = (files: FileList | null) => {
    if (!files || files.length === 0) return
    const file = files[0]
    // 校验扩展名
    const ext = file.name.split('.').pop()?.toLowerCase()
    if (!ext || !['json', 'yaml', 'yml', 'md'].includes(ext)) {
      toast.error('不支持的文件格式', { description: '请上传 .json / .yaml / .md 文件' })
      return
    }
    // 校验大小
    if (file.size > 1024 * 1024) {
      toast.error('文件过大', { description: '文件大小不能超过 1MB' })
      return
    }
    handleUpload(file)
  }

  // 拖拽处理
  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setDragOver(false)
    handleFileSelect(e.dataTransfer.files)
  }

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault()
    setDragOver(true)
  }

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault()
    setDragOver(false)
  }

  // ----------------------------------------------------
  // 从目录安装
  // ----------------------------------------------------

  const handleInstallFromCatalog = async (cat: CatalogSkill) => {
    setInstallingId(cat.id)
    try {
      const res = await api<{ skill: Skill }>('/api/skills', {
        method: 'POST',
        body: JSON.stringify({
          name: cat.name,
          description: cat.description,
          tags: cat.tags,
          category: cat.category,
          content: cat.trigger ? `> 触发条件：${cat.trigger}\n\n${cat.description}` : cat.description,
          enabled: true,
        }),
      })
      setSkills((prev) => [...prev, res.skill])
      toast.success(`已安装「${cat.displayName}」`)
    } catch (e) {
      const msg = (e as Error).message
      if (msg.includes('已存在')) {
        toast.error('技能名已存在', { description: '请先删除同名技能再安装' })
      } else {
        toast.error('安装失败', { description: msg })
      }
    } finally {
      setInstallingId(null)
    }
  }

  // ----------------------------------------------------
  // MCP 操作（调用真实 API 持久化）
  // ----------------------------------------------------

  // 加载 MCP 服务器列表
  const loadMcpServers = useCallback(async () => {
    setMcpLoading(true)
    try {
      const res = await api<{ servers: Array<{ id: string; name: string; url: string; command: string; enabled: boolean }> }>('/api/mcp/servers')
      setMcpServers(res.servers || [])
    } catch (e) {
      toast.error('加载 MCP 服务器失败', { description: (e as Error).message })
    } finally {
      setMcpLoading(false)
    }
  }, [])

  // 组件挂载时加载 MCP 服务器
  useEffect(() => {
    loadMcpServers()
  }, [loadMcpServers])

  const addMcp = async () => {
    if (!newMcp.name.trim() || !newMcp.url.trim()) return
    try {
      await api('/api/mcp/servers', {
        method: 'POST',
        body: JSON.stringify({
          name: newMcp.name.trim(),
          command: newMcp.command.trim() || 'npx',
          url: newMcp.url.trim(),
          transport: 'stdio',
          enabled: true,
        }),
      })
      setNewMcp({ name: '', url: '', command: '' })
      toast.success(`MCP 服务器「${newMcp.name}」已添加`)
      loadMcpServers()
    } catch (e) {
      toast.error('添加 MCP 服务器失败', { description: (e as Error).message })
    }
  }

  const toggleMcp = async (id: string) => {
    const server = mcpServers.find((s) => s.id === id)
    if (!server) return
    try {
      await api(`/api/mcp/servers/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ enabled: !server.enabled }),
      })
      loadMcpServers()
    } catch (e) {
      toast.error('切换状态失败', { description: (e as Error).message })
    }
  }

  const deleteMcp = async (id: string) => {
    try {
      await api(`/api/mcp/servers/${id}`, { method: 'DELETE' })
      toast.success('已删除')
      loadMcpServers()
    } catch (e) {
      toast.error('删除失败', { description: (e as Error).message })
    }
  }

  // ----------------------------------------------------
  // 过滤与计算
  // ----------------------------------------------------

  const filteredSkills = useMemo(() => {
    if (!skillSearch.trim()) return skills
    const q = skillSearch.toLowerCase()
    return skills.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q) ||
        s.tags.some((t) => t.toLowerCase().includes(q)),
    )
  }, [skills, skillSearch])

  const installedNames = useMemo(() => new Set(skills.map((s) => s.name)), [skills])

  // ----------------------------------------------------
  // 渲染
  // ----------------------------------------------------

  return (
    <div className="space-y-6">
      {/* Hero */}
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-violet-500 to-purple-600 text-white shadow-sm">
            <Sparkles className="h-4 w-4" />
          </div>
          <h2 className="text-2xl font-bold tracking-tight">Skill 市场</h2>
          <Badge variant="outline" className="font-mono text-[10px]">v3.3.0</Badge>
        </div>
        <p className="text-sm text-muted-foreground">管理技能与 MCP 服务器，扩展智能体能力</p>
      </div>

      {/* Tab */}
      <div className="flex items-center gap-2">
        <button onClick={() => setTab('skills')} className={cn('flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors', tab === 'skills' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground')}>
          <Sparkles className="h-3.5 w-3.5" /> 技能市场
          {skills.length > 0 && <Badge variant="outline" className="ml-1 h-4 text-[9px] px-1.5">{skills.length}</Badge>}
        </button>
        <button onClick={() => setTab('mcp')} className={cn('flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors', tab === 'mcp' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground')}>
          <Plug className="h-3.5 w-3.5" /> MCP 配置
          <Badge variant="outline" className="ml-1 h-4 text-[9px] px-1.5">{mcpServers.length}</Badge>
        </button>
      </div>

      {/* 技能市场 */}
      {tab === 'skills' && (
        <div className="space-y-4">
          {/* 操作栏 */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                value={skillSearch}
                onChange={(e) => setSkillSearch(e.target.value)}
                placeholder="搜索技能..."
                className="h-8 pl-8 text-sm"
              />
            </div>
            <div className="flex items-center gap-2 ml-auto">
              <Button
                variant="outline"
                size="sm"
                className="h-8"
                onClick={() => {
                  setCatalogOpen(true)
                  if (catalog.length === 0) loadCatalog()
                }}
              >
                <Package className="h-3.5 w-3.5 mr-1" /> 从目录安装
              </Button>
              <Button
                size="sm"
                className="h-8 bg-gradient-to-br from-violet-500 to-purple-600 text-white"
                onClick={() => setUploadOpen(true)}
              >
                <Upload className="h-3.5 w-3.5 mr-1" /> 上传技能
              </Button>
            </div>
          </div>

          {/* 已安装技能列表 */}
          {loadingSkills ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {Array.from({ length: 6 }).map((_, i) => (
                <Card key={i}>
                  <CardContent className="p-5 space-y-3">
                    <div className="flex items-start justify-between">
                      <Skeleton className="h-10 w-10 rounded-xl" />
                      <Skeleton className="h-4 w-12 rounded" />
                    </div>
                    <div className="space-y-1.5">
                      <Skeleton className="h-4 w-2/3" />
                      <Skeleton className="h-3 w-full" />
                    </div>
                    <div className="flex justify-between pt-1">
                      <Skeleton className="h-3 w-10 rounded" />
                      <Skeleton className="h-3 w-16 rounded" />
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          ) : filteredSkills.length === 0 ? (
            <Card>
              <CardContent className="p-8 text-center">
                <Package className="h-10 w-10 mx-auto text-muted-foreground/50 mb-2" />
                <p className="text-sm font-medium text-foreground">
                  {skillSearch ? '未找到匹配的技能' : '暂无已安装技能'}
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  {skillSearch ? '试试其他关键词' : '点击「上传技能」或「从目录安装」开始添加'}
                </p>
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredSkills.map((skill, idx) => {
                const Icon = CATEGORY_ICON_MAP[skill.category] || Globe
                return (
                  <Card
                    key={skill.id}
                    className="group relative overflow-hidden hover:shadow-lg hover:border-violet-500/40 transition-all stagger-in"
                    style={{ animationDelay: `${Math.min(idx * 40, 300)}ms` }}
                  >
                    <CardContent className="p-5 space-y-3">
                      <div className="flex items-start justify-between">
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500/15 to-purple-500/10 text-violet-600 dark:text-violet-400">
                          <Icon className="h-5 w-5" />
                        </div>
                        <div className="flex items-center gap-1.5">
                          {skill.isBuiltin && (
                            <Badge className="bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border-0 text-[9px]">内置</Badge>
                          )}
                          <Badge
                            className={cn(
                              'border-0 text-[9px]',
                              skill.enabled
                                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                : 'bg-muted text-muted-foreground',
                            )}
                          >
                            {skill.enabled ? '已启用' : '已禁用'}
                          </Badge>
                        </div>
                      </div>
                      <div>
                        <div className="flex items-center gap-1.5">
                          <h3 className="text-sm font-semibold">{skill.name}</h3>
                          <span className="text-[10px] text-muted-foreground font-mono">v{skill.version}</span>
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">{skill.description || '暂无描述'}</p>
                      </div>
                      {skill.tags.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {skill.tags.slice(0, 3).map((tag) => (
                            <Badge key={tag} variant="outline" className="text-[9px] px-1.5 h-4 font-normal">
                              {tag}
                            </Badge>
                          ))}
                          {skill.tags.length > 3 && (
                            <span className="text-[9px] text-muted-foreground">+{skill.tags.length - 3}</span>
                          )}
                        </div>
                      )}
                      <div className="flex items-center justify-between pt-1 border-t">
                        <span className={cn('text-[9px] px-1.5 py-0.5 rounded font-medium', CATEGORY_COLORS[skill.category] || 'bg-muted text-muted-foreground')}>
                          {skill.category}
                        </span>
                        <div className="flex items-center gap-1">
                          <Switch
                            checked={skill.enabled}
                            onCheckedChange={() => toggleSkill(skill)}
                            className="scale-75"
                          />
                          {!skill.isBuiltin && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 w-7 p-0 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                              onClick={() => setDeleteId(skill.id)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* MCP 配置 */}
      {tab === 'mcp' && (
        <div className="space-y-4">
          {/* 说明 */}
          <Card className="border-violet-500/20 bg-violet-500/5">
            <CardContent className="p-4">
              <div className="flex items-start gap-2">
                <Plug className="h-4 w-4 text-violet-500 mt-0.5 shrink-0" />
                <div className="text-xs text-muted-foreground space-y-1">
                  <p><span className="font-medium text-foreground">MCP (Model Context Protocol)</span> 是标准化的 AI 工具调用协议。</p>
                  <p>配置 MCP 服务器后，对话中的智能体可自动调用这些工具（文件系统、数据库、API 等）。</p>
                  <p>支持 <code className="bg-muted px-1 rounded">npx</code> 命令行启动 或 <code className="bg-muted px-1 rounded">URL</code> 远程服务器。</p>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* 已配置的 MCP 服务器 */}
          <div className="space-y-2">
            {mcpServers.map(server => (
              <Card key={server.id} className="overflow-hidden">
                <CardContent className="p-3 flex items-center gap-3">
                  <div className={cn('flex h-8 w-8 items-center justify-center rounded-lg shrink-0', server.enabled ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' : 'bg-muted text-muted-foreground')}>
                    <Plug className="h-4 w-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium">{server.name}</span>
                      <Badge variant="outline" className="h-4 text-[9px] px-1.5">{server.enabled ? '已启用' : '已禁用'}</Badge>
                    </div>
                    <div className="text-[10px] text-muted-foreground font-mono truncate">{server.url}</div>
                  </div>
                  <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => toggleMcp(server.id)}>
                    {server.enabled ? '禁用' : '启用'}
                  </Button>
                  <Button variant="ghost" size="sm" className="h-7 w-7 p-0 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10" onClick={() => deleteMcp(server.id)}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>

          {/* 添加新 MCP 服务器 */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold flex items-center gap-1.5">
                <Plus className="h-3.5 w-3.5 text-emerald-500" /> 添加 MCP 服务器
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">名称</Label>
                  <Input value={newMcp.name} onChange={(e) => setNewMcp({ ...newMcp, name: e.target.value })} placeholder="如：filesystem" className="h-8 text-sm" />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">启动命令</Label>
                  <Input value={newMcp.command} onChange={(e) => setNewMcp({ ...newMcp, command: e.target.value })} placeholder="如：npx" className="h-8 text-sm" />
                </div>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">URL 或命令参数</Label>
                <Input value={newMcp.url} onChange={(e) => setNewMcp({ ...newMcp, url: e.target.value })} placeholder="如：npx @anthropic-ai/mcp-filesystem /path" className="h-8 text-sm" />
              </div>
              <Button onClick={addMcp} disabled={!newMcp.name.trim() || !newMcp.url.trim()} size="sm" className="bg-gradient-to-br from-emerald-500 to-teal-600 text-white">
                <Plus className="h-3.5 w-3.5 mr-1" /> 添加服务器
              </Button>
            </CardContent>
          </Card>
        </div>
      )}

      {/* ============ 上传技能对话框 ============ */}
      <Dialog open={uploadOpen} onOpenChange={(open) => !uploading && setUploadOpen(open)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-1.5">
              <Upload className="h-4 w-4 text-violet-500" /> 上传技能定义文件
            </DialogTitle>
            <DialogDescription>
              支持 .json / .yaml / .md 格式，文件大小不超过 1MB
            </DialogDescription>
          </DialogHeader>

          {uploading ? (
            <div className="space-y-3 py-4">
              <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                正在上传...
              </div>
              <Progress value={uploadProgress} className="h-2" />
              <p className="text-center text-xs text-muted-foreground">{uploadProgress}%</p>
            </div>
          ) : (
            <div
              className={cn(
                'border-2 border-dashed rounded-lg p-8 text-center transition-colors cursor-pointer',
                dragOver
                  ? 'border-violet-500 bg-violet-500/5'
                  : 'border-muted-foreground/25 hover:border-violet-500/50 hover:bg-violet-500/5',
              )}
              onClick={() => fileInputRef.current?.click()}
              onDrop={handleDrop}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
            >
              <UploadCloud className={cn('h-10 w-10 mx-auto mb-3 transition-colors', dragOver ? 'text-violet-500' : 'text-muted-foreground/50')} />
              <p className="text-sm font-medium text-foreground">
                {dragOver ? '松开以上传文件' : '点击或拖拽文件到此区域'}
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                支持 .json / .yaml / .yml / .md 格式
              </p>
              <input
                ref={fileInputRef}
                type="file"
                className="hidden"
                accept=".json,.yaml,.yml,.md"
                onChange={(e) => handleFileSelect(e.target.files)}
              />
            </div>
          )}

          {!uploading && (
            <div className="rounded-md bg-muted/50 p-3 space-y-1.5">
              <p className="text-xs font-medium text-foreground">技能定义格式示例：</p>
              <pre className="text-[10px] text-muted-foreground font-mono overflow-x-auto">
{`{
  "name": "my-skill",
  "description": "技能描述",
  "category": "coding",
  "tags": ["tag1"],
  "content": "技能提示词",
  "enabled": true
}`}
              </pre>
              <p className="text-[10px] text-muted-foreground">
                <FileCode className="inline h-3 w-3 mr-1" />
                Markdown 文件从 frontmatter 提取定义，正文作为 content
              </p>
            </div>
          )}

          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setUploadOpen(false)}
              disabled={uploading}
            >
              取消
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ============ 从目录安装对话框 ============ */}
      <Dialog open={catalogOpen} onOpenChange={setCatalogOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[80vh] overflow-hidden flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-1.5">
              <Package className="h-4 w-4 text-violet-500" /> 技能目录
            </DialogTitle>
            <DialogDescription>
              从内置目录安装技能，共 {catalog.length} 个可用技能
            </DialogDescription>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto -mx-2 px-2 space-y-2">
            {loadingCatalog ? (
              <div className="space-y-2 py-2">
                {Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="flex items-center gap-3 p-3 rounded-lg border">
                    <Skeleton className="h-9 w-9 rounded-lg shrink-0" />
                    <div className="flex-1 space-y-1.5">
                      <Skeleton className="h-3.5 w-1/3" />
                      <Skeleton className="h-3 w-full" />
                    </div>
                    <Skeleton className="h-7 w-16 rounded" />
                  </div>
                ))}
              </div>
            ) : catalog.length === 0 ? (
              <div className="py-8 text-center text-sm text-muted-foreground">
                目录为空
              </div>
            ) : (
              catalog.map((cat) => {
                const Icon = CATEGORY_ICON_MAP[cat.category] || Globe
                const isInstalled = installedNames.has(cat.name)
                return (
                  <div
                    key={cat.id}
                    className="flex items-start gap-3 p-3 rounded-lg border hover:border-violet-500/40 transition-colors"
                  >
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-violet-500/15 to-purple-500/10 text-violet-600 dark:text-violet-400 shrink-0">
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-medium">{cat.displayName}</span>
                        <Badge variant="outline" className="h-4 text-[9px] px-1.5 font-mono font-normal">
                          {cat.name}
                        </Badge>
                        <span className={cn('text-[9px] px-1.5 py-0.5 rounded font-medium', PRIORITY_COLOR[cat.priority])}>
                          {PRIORITY_LABEL[cat.priority]}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground line-clamp-2">{cat.description}</p>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={cn('text-[9px] px-1.5 py-0.5 rounded font-medium', CATEGORY_COLORS[cat.category] || 'bg-muted text-muted-foreground')}>
                          {cat.category}
                        </span>
                        {cat.source !== 'builtin' && (
                          <span className="text-[9px] text-muted-foreground">
                            来源：{cat.source}
                          </span>
                        )}
                        {cat.stars && (
                          <span className="text-[9px] text-amber-500">★ {cat.stars}</span>
                        )}
                      </div>
                    </div>
                    <div className="shrink-0">
                      {isInstalled ? (
                        <Badge className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-0 text-[9px]">
                          <CheckCircle2 className="h-3 w-3 mr-1" /> 已安装
                        </Badge>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs"
                          disabled={installingId === cat.id}
                          onClick={() => handleInstallFromCatalog(cat)}
                        >
                          {installingId === cat.id ? (
                            <Loader2 className="h-3 w-3 mr-1 animate-spin" />
                          ) : (
                            <Plus className="h-3 w-3 mr-1" />
                          )}
                          安装
                        </Button>
                      )}
                    </div>
                  </div>
                )
              })
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setCatalogOpen(false)}>
              关闭
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ============ 删除确认对话框 ============ */}
      <AlertDialog open={!!deleteId} onOpenChange={(open) => !deleting && setDeleteId(open ? deleteId : null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认删除技能？</AlertDialogTitle>
            <AlertDialogDescription>
              此操作不可撤销，删除后技能将无法恢复。内置技能不可删除。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDelete}
              disabled={deleting}
              className="bg-rose-600 hover:bg-rose-700 text-white"
            >
              {deleting ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : null}
              确认删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
