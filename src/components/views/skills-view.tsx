'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { useCurrentUserRole } from '@/lib/use-current-user-role'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { Skeleton } from '@/components/ui/skeleton'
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
  LayoutDashboard,
  Download,
  Clock,
  FlaskConical,
} from 'lucide-react'
import { cn } from '@/lib/utils'

import { SkillsDashboard } from '@/components/skills/skills-dashboard'
import { SkillsList } from '@/components/skills/skills-list'
import { SkillEditorDialog } from '@/components/skills/skill-editor-dialog'
import { SkillsEvolutionPanel } from '@/components/skills/skills-evolution-panel'
import { AgentSkillAssignDialog } from '@/components/skills/skills-agent-assign-dialog'
import { CATEGORIES, CATEGORY_LABEL_MAP } from '@/components/skills/types'
import type { SkillData, CatalogSkill, SkillFormData } from '@/components/skills/types'

// ----------------------------------------------------
// 上传辅助函数
// 技能文件在前端解析为结构化字段后，走标准 POST /api/skills 创建，
// 与「创建技能」对话框共用同一套校验与鉴权。
// ----------------------------------------------------

const SKILL_CATEGORIES = new Set<string>(CATEGORIES.map((c) => c.value))

function parseStringList(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map((item) => String(item).trim()).filter(Boolean)
  if (typeof raw !== 'string') return []
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
}

/** 去掉 YAML 标量两侧的引号 */
function unquote(raw: string): string {
  const trimmed = raw.trim()
  if (trimmed.length >= 2) {
    const first = trimmed[0]
    const last = trimmed[trimmed.length - 1]
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      return trimmed.slice(1, -1)
    }
  }
  return trimmed
}

/**
 * 解析 SKILL.md 的 YAML frontmatter
 * 仅支持 `key: value`、行内数组 `[a, b]` 与多行 `- item`，覆盖技能文件的常见写法。
 * 不引入额外 YAML 依赖；遇到不支持的语法时返回 ok=false，由调用方给出明确报错。
 */
function parseFrontmatter(source: string): { data: Record<string, unknown>; ok: boolean } {
  const data: Record<string, unknown> = {}
  const lines = source.split(/\r?\n/)
  let currentListKey: string | null = null

  for (const line of lines) {
    if (!line.trim() || line.trim().startsWith('#')) continue

    // 多行数组项：  - value
    const listItem = /^\s*-\s+(.*)$/.exec(line)
    if (listItem && currentListKey) {
      const arr = data[currentListKey]
      if (Array.isArray(arr)) arr.push(unquote(listItem[1]))
      continue
    }

    const kv = /^([A-Za-z_][\w-]*)\s*:\s*(.*)$/.exec(line)
    if (!kv) return { data: {}, ok: false }
    const [, key, rawValue] = kv
    const value = rawValue.trim()

    if (value === '') {
      data[key] = []
      currentListKey = key
      continue
    }
    currentListKey = null
    if (value.startsWith('[') && value.endsWith(']')) {
      data[key] = value
        .slice(1, -1)
        .split(',')
        .map((item) => unquote(item))
        .filter(Boolean)
    } else {
      data[key] = unquote(value)
    }
  }
  return { data, ok: true }
}

/**
 * 解析技能文件
 * - .md：解析 YAML frontmatter（name/description/tags/tools/category/version），正文作为 content
 * - .yml/.yaml：整个文件视为 YAML，字段同上
 */
async function parseSkillFile(file: File): Promise<SkillFormData> {
  const text = await file.text()
  const fallbackName = file.name.replace(/\.(md|ya?ml)$/i, '').trim() || '未命名技能'

  let frontmatter: Record<string, unknown> = {}
  let content = text

  const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text)
  if (fmMatch) {
    const parsed = parseFrontmatter(fmMatch[1])
    if (!parsed.ok) throw new Error('技能文件的 frontmatter 不是合法 YAML（仅支持 key: value 与列表语法）')
    frontmatter = parsed.data
    content = text.slice(fmMatch[0].length)
  } else if (/\.ya?ml$/i.test(file.name)) {
    const parsed = parseFrontmatter(text)
    if (!parsed.ok) throw new Error('技能文件不是合法 YAML（仅支持 key: value 与列表语法）')
    frontmatter = parsed.data
    content = typeof frontmatter.content === 'string' ? frontmatter.content : ''
  }

  const rawCategory = String(frontmatter.category ?? 'general').trim()
  const name = String(frontmatter.name ?? fallbackName).trim()
  if (!name) throw new Error('技能文件缺少 name 字段')

  return {
    name,
    description: String(frontmatter.description ?? '').trim(),
    content: content.trim(),
    tools: parseStringList(frontmatter.tools),
    tags: parseStringList(frontmatter.tags),
    category: SKILL_CATEGORIES.has(rawCategory) ? rawCategory : 'general',
    version: String(frontmatter.version ?? '1.0.0').trim() || '1.0.0',
    enabled: frontmatter.enabled === undefined ? true : String(frontmatter.enabled) !== 'false',
  }
}

async function uploadSkillFile(file: File, onProgress?: (percent: number) => void): Promise<SkillData> {
  onProgress?.(10)
  const form = await parseSkillFile(file)
  onProgress?.(60)

  const res = await api<{ skill: SkillData }>('/api/skills', {
    method: 'POST',
    body: JSON.stringify(form),
  })
  onProgress?.(100)
  return res.skill
}

// ----------------------------------------------------
// MCP 面板
// ----------------------------------------------------

function McpPanel() {
  const role = useCurrentUserRole()
  const isAdmin = role === 'admin'
  const [servers, setServers] = useState<Array<{ id: string; name: string; url: string; command: string; enabled: boolean }>>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({ name: '', url: '', command: '' })

  const loadMcp = useCallback(async () => {
    setLoading(true)
    try {
      const res = await api<{ servers: Array<{ id: string; name: string; url: string; command: string; enabled: boolean }> }>('/api/mcp/servers')
      setServers(res.servers || [])
    } catch { toast.error('加载 MCP 配置失败') }
    finally { setLoading(false) }
  }, [])

  useEffect(() => { loadMcp() }, [loadMcp])

  const handleAdd = async () => {
    if (!form.name.trim() || (!form.url.trim() && !form.command.trim())) {
      toast.error('名称和 URL/命令至少填一项')
      return
    }
    setSaving(true)
    try {
      const res = await api<{ server: { id: string } }>('/api/mcp/servers', { method: 'POST', body: JSON.stringify(form) })
      toast.success('MCP 服务器已添加')
      setForm({ name: '', url: '', command: '' })
      await loadMcp()
    } catch { toast.error('添加失败') }
    finally { setSaving(false) }
  }

  const handleToggle = async (id: string, enabled: boolean) => {
    try {
      await api(`/api/mcp/servers/${id}`, { method: 'PATCH', body: JSON.stringify({ enabled }) })
      setServers((prev) => prev.map((s) => (s.id === id ? { ...s, enabled } : s)))
    } catch { toast.error('更新失败') }
  }

  const handleDelete = async (id: string) => {
    try {
      await api(`/api/mcp/servers/${id}`, { method: 'DELETE' })
      setServers((prev) => prev.filter((s) => s.id !== id))
      toast.success('已删除')
    } catch { toast.error('删除失败') }
  }

  return (
    <div className="space-y-6">
      {isAdmin && (
        <Card className="shadow-none">
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2"><Plug className="size-4" />添加 MCP 服务器</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="mcp-name">名称</Label>
                <Input id="mcp-name" value={form.name} onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))} placeholder="my-server" />
              </div>
              <div className="space-y-1.5 sm:col-span-1">
                <Label htmlFor="mcp-url">URL</Label>
                <Input id="mcp-url" value={form.url} onChange={(e) => setForm((p) => ({ ...p, url: e.target.value }))} placeholder="http://localhost:3000" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="mcp-cmd">命令</Label>
                <Input id="mcp-cmd" value={form.command} onChange={(e) => setForm((p) => ({ ...p, command: e.target.value }))} placeholder="npx -y @scope/server" />
              </div>
            </div>
            <Button onClick={handleAdd} disabled={saving} size="sm" className="gap-1.5">
              <Plus className="size-3.5" />添加服务器
            </Button>
          </CardContent>
        </Card>
      )}

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)}
        </div>
      ) : servers.length === 0 ? (
        <div className="text-center py-12 text-muted-foreground text-sm">暂无 MCP 服务器，添加一个开始使用</div>
      ) : (
        <div className="space-y-3">
          {servers.map((s) => (
            <Card key={s.id} className="shadow-none">
              <CardContent className="p-4 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-medium text-sm">{s.name}</div>
                  <div className="text-xs text-muted-foreground mt-0.5 truncate">{s.url || s.command}</div>
                </div>
                {isAdmin && (
                  <div className="flex items-center gap-2 shrink-0">
                    <Switch checked={s.enabled} onCheckedChange={(v) => handleToggle(s.id, v)} />
                    <Button variant="ghost" size="icon" className="size-7" onClick={() => handleDelete(s.id)}>
                      <Trash2 className="size-3.5 text-destructive" />
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}

// ----------------------------------------------------
// 目录面板
// ----------------------------------------------------

function CatalogPanel({ onInstalled }: { onInstalled: () => void }) {
  const [catalog, setCatalog] = useState<CatalogSkill[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [installingId, setInstallingId] = useState<string | null>(null)

  const loadCatalog = useCallback(async () => {
    setLoading(true)
    try {
      const res = await api<{ skills: CatalogSkill[] }>('/api/skills/catalog')
      setCatalog(res.skills || [])
    } catch { toast.error('加载目录失败') }
    finally { setLoading(false) }
  }, [])

  useEffect(() => { loadCatalog() }, [loadCatalog])

  const visibleCategories = [
    { value: 'all', label: '全部' },
    { value: 'dev-lifecycle', label: '开发周期' },
    { value: 'quality-security', label: '质量安全' },
    { value: 'tools-platform', label: '工具平台' },
    { value: 'creative-media', label: '创意媒体' },
    { value: 'knowledge', label: '知识增强' },
    { value: 'role-preset', label: '角色预设' },
  ]

  const filtered = catalog.filter((s) => {
    const matchSearch = !search || s.displayName.includes(search) || s.description.includes(search) || s.tags.some((t) => t.includes(search))
    const matchCat = !category || category === 'all' || s.category === category
    return matchSearch && matchCat
  })

  const priorityLabels = { core: '核心', recommended: '推荐', optional: '可选' }
  const priorityColors: Record<string, string> = {
    core: 'bg-rose-500/10 text-rose-600 dark:text-rose-400',
    recommended: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
    optional: 'bg-muted text-muted-foreground',
  }

  const handleInstall = useCallback(async (item: CatalogSkill) => {
    setInstallingId(item.id)
    try {
      await api('/api/skills', {
        method: 'POST',
        body: JSON.stringify({
          name: item.name,
          description: item.description,
          category: item.category,
          tags: item.tags,
          tools: item.capabilities || [],
          content: `# ${item.displayName}\n\n${item.description}\n\n## 能力\n${item.capabilities.map((c) => `- ${c}`).join('\n')}`,
          enabled: true,
          version: '1.0.0',
        }),
      })
      toast.success(`"${item.displayName}" 安装成功`)
      onInstalled()
    } catch { toast.error('安装失败，可能已存在同名技能') }
    finally { setInstallingId(null) }
  }, [onInstalled])

  return (
    <div className="space-y-4">
      <div className="flex gap-2 flex-col sm:flex-row">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="搜索目录..." className="pl-8 h-9 text-sm" />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {visibleCategories.map((c) => (
            <Badge
              key={c.value}
              variant={category === c.value || (!category && c.value === 'all') ? 'default' : 'outline'}
              className="cursor-pointer text-xs"
              onClick={() => setCategory(c.value === 'all' ? '' : c.value)}
            >
              {c.label}
            </Badge>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-24" />)}
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-12 text-muted-foreground text-sm">没有匹配的技能</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filtered.map((item) => (
            <Card key={item.id} className="shadow-none hover:shadow-sm transition-shadow">
              <CardContent className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-semibold text-sm">{item.displayName}</h3>
                      <Badge className={cn('text-[10px] h-4.5', priorityColors[item.priority])}>
                        {priorityLabels[item.priority]}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{item.description}</p>
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {item.tags.slice(0, 3).map((tag) => (
                        <Badge key={tag} variant="secondary" className="text-[10px] h-4 px-1 py-0">{tag}</Badge>
                      ))}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs shrink-0"
                    onClick={() => handleInstall(item)}
                    disabled={installingId === item.id}
                  >
                    {installingId === item.id ? <Loader2 className="size-3 animate-spin mr-1" /> : <Download className="size-3 mr-1" />}
                    安装
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}

// ----------------------------------------------------
// 主视图
// ----------------------------------------------------

export function SkillsView() {
  const role = useCurrentUserRole()
  const isAdmin = role === 'admin'
  const [tab, setTab] = useState('dashboard')

  const [skills, setSkills] = useState<SkillData[]>([])
  const [loadingSkills, setLoadingSkills] = useState(true)
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid')

  const [editorOpen, setEditorOpen] = useState(false)
  const [editingSkill, setEditingSkill] = useState<SkillData | null>(null)

  const [assignOpen, setAssignOpen] = useState(false)
  const [assignSkill, setAssignSkill] = useState<SkillData | null>(null)
  const [agentCounts, setAgentCounts] = useState<Record<string, number>>({})

  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)

  const [uploadOpen, setUploadOpen] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState(0)
  const [dragOver, setDragOver] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const loadSkills = useCallback(async () => {
    setLoadingSkills(true)
    try {
      const res = await api<{ skills: SkillData[] }>('/api/skills')
      const safe = (res.skills || []).map((s) => ({
        ...s,
        tags: Array.isArray(s.tags) ? s.tags : [],
        tools: Array.isArray(s.tools) ? s.tools : [],
      }))
      setSkills(safe)
    } catch { toast.error('加载技能失败') }
    finally { setLoadingSkills(false) }
  }, [])

  useEffect(() => { loadSkills() }, [loadSkills])

  const loadAgentCounts = useCallback(async (skillList: SkillData[]) => {
    if (!isAdmin) return
    const counts: Record<string, number> = {}
    await Promise.all(skillList.map(async (s) => {
      try {
        const res = await api<{ assigned: { agentId: string }[] }>(`/api/skills/${s.id}/agents`)
        counts[s.id] = res.assigned.length
      } catch { counts[s.id] = 0 }
    }))
    setAgentCounts(counts)
  }, [isAdmin])

  useEffect(() => {
    if (isAdmin && skills.length > 0) loadAgentCounts(skills)
  }, [skills, loadAgentCounts, isAdmin])

  const handleCreate = () => {
    setEditingSkill(null)
    setEditorOpen(true)
  }

  const handleEdit = (skill: SkillData) => {
    setEditingSkill(skill)
    setEditorOpen(true)
  }

  const handleAssign = (skill: SkillData) => {
    setAssignSkill(skill)
    setAssignOpen(true)
  }

  const handleSave = async (data: SkillFormData, id?: string): Promise<boolean> => {
    try {
      if (id) {
        await api(`/api/skills/${id}`, { method: 'PATCH', body: JSON.stringify(data) })
        toast.success('技能已更新')
      } else {
        await api('/api/skills', { method: 'POST', body: JSON.stringify(data) })
        toast.success('技能已创建')
      }
      await loadSkills()
      return true
    } catch (e) {
      toast.error((e as Error).message || '保存失败')
      return false
    }
  }

  const handleDelete = async () => {
    if (!deleteId) return
    setDeleting(true)
    try {
      await api(`/api/skills/${deleteId}`, { method: 'DELETE' })
      toast.success('技能已删除')
      setDeleteId(null)
      await loadSkills()
    } catch (e) {
      toast.error((e as Error).message || '删除失败')
    }
    finally { setDeleting(false) }
  }

  const handleToggle = async (skill: SkillData, enabled: boolean) => {
    const prev = [...skills]
    setSkills((s) => s.map((x) => (x.id === skill.id ? { ...x, enabled } : x)))
    try {
      await api(`/api/skills/${skill.id}`, { method: 'PATCH', body: JSON.stringify({ enabled }) })
    } catch {
      setSkills(prev)
      toast.error('更新失败')
    }
  }

  const handleUpload = async (file: File) => {
    setUploading(true)
    setUploadProgress(0)
    try {
      await uploadSkillFile(file, setUploadProgress)
      toast.success('技能文件上传成功')
      setUploadOpen(false)
      await loadSkills()
    } catch (e) {
      toast.error((e as Error).message || '上传失败')
    }
    finally { setUploading(false) }
  }

  return (
    <div className="space-y-6 p-4 md:p-6 max-w-6xl mx-auto">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Sparkles className="size-5 text-primary" />技能管理
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">管理 Agent 技能库，让智能体学会复用经验</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setUploadOpen(true)} className="gap-1.5">
            <Upload className="size-3.5" />上传文件
          </Button>
          <Button size="sm" onClick={handleCreate} className="gap-1.5">
            <Plus className="size-3.5" />创建技能
          </Button>
        </div>
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="dashboard" className="gap-1.5"><LayoutDashboard className="size-3.5" />概览</TabsTrigger>
          <TabsTrigger value="skills" className="gap-1.5"><Package className="size-3.5" />全部技能</TabsTrigger>
          <TabsTrigger value="catalog" className="gap-1.5"><Globe className="size-3.5" />技能市场</TabsTrigger>
          <TabsTrigger value="mcp" className="gap-1.5"><Plug className="size-3.5" />MCP 配置</TabsTrigger>
          <TabsTrigger value="evolution" className="gap-1.5"><FlaskConical className="size-3.5" />进化引擎</TabsTrigger>
        </TabsList>

        <TabsContent value="dashboard" className="mt-4">
          <SkillsDashboard />
          <div className="mt-6">
            <h2 className="text-sm font-semibold mb-3 flex items-center gap-2">
              <Clock className="size-3.5" />最近更新
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {loadingSkills ? (
                Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-20" />)
              ) : skills.slice(0, 4).length === 0 ? (
                <p className="text-sm text-muted-foreground col-span-full py-8 text-center">还没有任何技能</p>
              ) : (
                skills.slice(0, 4).map((s) => (
                  <Card key={s.id} className="shadow-none">
                    <CardContent className="p-4 flex items-center justify-between">
                      <div className="min-w-0">
                        <div className="text-sm font-medium truncate">{s.name}</div>
                        <div className="text-xs text-muted-foreground truncate mt-0.5">{s.description}</div>
                      </div>
                      <Badge variant={s.enabled ? 'default' : 'secondary'} className="text-[10px] shrink-0 ml-2">
                        {s.enabled ? '启用' : '禁用'}
                      </Badge>
                    </CardContent>
                  </Card>
                ))
              )}
            </div>
          </div>
        </TabsContent>

        <TabsContent value="skills" className="mt-4">
          <SkillsList
            skills={skills}
            loading={loadingSkills}
            search={search}
            onSearchChange={setSearch}
            category={category}
            onCategoryChange={setCategory}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            onCreate={handleCreate}
            onEdit={handleEdit}
            onDelete={(s) => setDeleteId(s.id)}
            onToggle={handleToggle}
            onAssign={handleAssign}
            agentCounts={agentCounts}
          />
        </TabsContent>

        <TabsContent value="catalog" className="mt-4">
          <CatalogPanel onInstalled={loadSkills} />
        </TabsContent>

        <TabsContent value="mcp" className="mt-4">
          <McpPanel />
        </TabsContent>

        <TabsContent value="evolution" className="mt-4">
          <SkillsEvolutionPanel />
        </TabsContent>
      </Tabs>

      {/* 编辑器 */}
      <SkillEditorDialog
        open={editorOpen}
        onOpenChange={setEditorOpen}
        skill={editingSkill}
        onSave={handleSave}
      />

      {/* Agent 分配 */}
      <AgentSkillAssignDialog
        open={assignOpen}
        onOpenChange={setAssignOpen}
        skill={assignSkill}
        onUpdated={() => { loadSkills().then(() => loadAgentCounts(skills)) }}
      />

      {/* 上传 */}
      <Dialog open={uploadOpen} onOpenChange={setUploadOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>上传技能文件</DialogTitle>
            <DialogDescription>上传 SKILL.md 格式的技能定义文件</DialogDescription>
          </DialogHeader>
          <div
            className={cn(
              'border-2 border-dashed rounded-lg p-8 text-center transition-colors',
              dragOver ? 'border-primary bg-primary/5' : 'border-muted-foreground/20',
              uploading && 'pointer-events-none opacity-50'
            )}
            onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault()
              setDragOver(false)
              const file = e.dataTransfer.files?.[0]
              if (file && (file.name.endsWith('.md') || file.name.endsWith('.yml') || file.name.endsWith('.yaml'))) {
                handleUpload(file)
              } else { toast.error('仅支持 .md / .yml / .yaml 文件') }
            }}
          >
            {uploading ? (
              <div className="space-y-3">
                <Loader2 className="size-8 mx-auto animate-spin text-primary" />
                <p className="text-sm text-muted-foreground">上传中...</p>
                <Progress value={uploadProgress} className="h-1.5 max-w-xs mx-auto" />
              </div>
            ) : (
              <>
                <UploadCloud className="size-8 mx-auto text-muted-foreground mb-3" />
                <p className="text-sm font-medium">拖拽文件到此处，或点击选择</p>
                <p className="text-xs text-muted-foreground mt-1">支持 .md（SKILL.md）格式</p>
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-3"
                  onClick={() => fileInputRef.current?.click()}
                >
                  选择文件
                </Button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".md,.yml,.yaml"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    if (file) handleUpload(file)
                    e.target.value = ''
                  }}
                />
              </>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setUploadOpen(false)} disabled={uploading}>取消</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 删除确认 */}
      <AlertDialog open={!!deleteId} onOpenChange={(o) => { if (!o) setDeleteId(null) }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认删除？</AlertDialogTitle>
            <AlertDialogDescription>
              删除后无法恢复。关联到此技能的 Agent 将失去该能力。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>取消</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} disabled={deleting} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              {deleting ? '删除中...' : '确认删除'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
