'use client'

// 智能体平台综合管理视图：技能 / MCP 服务器 / 工具安全 / 任务循环 / 子智能体
// 通过 Tab 切换五个功能模块，每个模块独立加载数据、提供增删改查与弹窗表单

import { useState, useEffect, useCallback } from 'react'
import { cn } from '@/lib/utils'
import { api } from '@/lib/api'
import { useCurrentUserRole } from '@/lib/use-current-user-role'
import { toast } from 'sonner'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui/tabs'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import {
  Sparkles,
  Server,
  Shield,
  RefreshCw,
  Bot,
  Plus,
  Pencil,
  Trash2,
  Loader2,
  PlugZap,
  Power,
  Wrench,
  Eye,
  Play,
  Send,
  StopCircle,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Layers,
} from 'lucide-react'

// ============ 通用：空状态 ============
function EmptyState({ icon: Icon, title, desc }: { icon: typeof Bot; title: string; desc?: string }) {
  return (
    <div className="rounded-lg border border-dashed border-border p-8 text-center">
      <Icon className="h-8 w-8 mx-auto text-muted-foreground/50 mb-2" />
      <p className="text-sm text-muted-foreground">{title}</p>
      {desc && <p className="text-xs text-muted-foreground/70 mt-1">{desc}</p>}
    </div>
  )
}

// ============ 通用：错误提示 ============
function ErrorBar({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex items-center gap-2 text-sm text-rose-600 dark:text-rose-400 rounded-md bg-rose-500/5 border border-rose-500/20 px-3 py-2">
      <AlertTriangle className="h-4 w-4 shrink-0" />
      <span className="flex-1 truncate">{message}</span>
      {onRetry && (
        <Button size="sm" variant="outline" onClick={onRetry} className="h-7 text-xs">
          重试
        </Button>
      )}
    </div>
  )
}

// ====================================================
// Tab 1: 技能管理（Skills）
// ====================================================
interface Skill {
  id: string
  name: string
  description?: string
  content?: string
  category?: string
  tags?: string[] | string
  enabled?: boolean
  isBuiltin?: boolean
  builtin?: boolean
  createdAt?: string
}

function SkillsTab() {
  const isAdmin = useCurrentUserRole() === 'admin'
  const [skills, setSkills] = useState<Skill[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [initializing, setInitializing] = useState(false)

  // 创建/编辑弹窗
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<Skill | null>(null)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({ name: '', description: '', content: '', category: '', tags: '' })

  const load = useCallback(async () => {
    if (!isAdmin) {
      setLoading(false)
      setSkills([])
      setError(null)
      return
    }
    setLoading(true)
    setError(null)
    try {
      const data = await api<{ skills: Skill[] } | Skill[]>('/api/skills')
      const list = Array.isArray(data) ? data : data.skills
      setSkills(list || [])
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [isAdmin])

  useEffect(() => {
    load()
  }, [load])

  const handleInitialize = async () => {
    if (!confirm('确认初始化内置技能？已存在的同名技能将被跳过或覆盖。')) return
    setInitializing(true)
    try {
      const data = await api<{ initialized?: number; count?: number }>('/api/skills/initialize', {
        method: 'POST',
      })
      toast.success(`已初始化 ${data.initialized ?? data.count ?? 0} 个内置技能`)
      load()
    } catch (e) {
      toast.error('初始化失败', { description: (e as Error).message })
    } finally {
      setInitializing(false)
    }
  }

  const openCreate = () => {
    setEditing(null)
    setForm({ name: '', description: '', content: '', category: '', tags: '' })
    setDialogOpen(true)
  }

  const openEdit = (s: Skill) => {
    setEditing(s)
    const tagsVal = Array.isArray(s.tags) ? s.tags.join(', ') : (s.tags || '')
    setForm({
      name: s.name,
      description: s.description || '',
      content: s.content || '',
      category: s.category || '',
      tags: tagsVal,
    })
    setDialogOpen(true)
  }

  const handleSave = async () => {
    if (!form.name.trim()) {
      toast.error('技能名称必填')
      return
    }
    setSaving(true)
    try {
      const payload = {
        name: form.name.trim(),
        description: form.description.trim(),
        content: form.content,
        category: form.category.trim() || undefined,
        tags: form.tags.split(',').map((t) => t.trim()).filter(Boolean),
      }
      if (editing) {
        await api(`/api/skills/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        })
        toast.success(`技能「${form.name}」已更新`)
      } else {
        await api('/api/skills', {
          method: 'POST',
          body: JSON.stringify(payload),
        })
        toast.success(`技能「${form.name}」已创建`)
      }
      setDialogOpen(false)
      load()
    } catch (e) {
      toast.error('保存失败', { description: (e as Error).message })
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (s: Skill) => {
    if (!confirm(`确认删除技能「${s.name}」？`)) return
    try {
      await api(`/api/skills/${s.id}`, { method: 'DELETE' })
      toast.success(`已删除「${s.name}」`)
      load()
    } catch (e) {
      toast.error('删除失败', { description: (e as Error).message })
    }
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <div className="flex h-6 w-6 items-center justify-center rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                <Sparkles className="h-3.5 w-3.5" />
              </div>
              技能管理
              <Badge variant="outline" className="h-5 text-[10px] font-normal">{skills.length} 个</Badge>
            </CardTitle>
            <CardDescription className="text-xs mt-1">管理智能体可调用的技能，支持内置初始化与自定义创建</CardDescription>
          </div>
          <div className="flex items-center gap-2">
            {isAdmin && (
              <>
                <Button size="sm" variant="outline" onClick={handleInitialize} disabled={initializing} className="h-8 text-xs">
                  {initializing ? <Loader2 className="h-3 w-3 mr-1 animate-spin" /> : <RefreshCw className="h-3 w-3 mr-1" />}
                  初始化内置技能
                </Button>
                <Button size="sm" onClick={openCreate} className="h-8 text-xs gap-1.5">
                  <Plus className="h-3.5 w-3.5" />
                  创建技能
                </Button>
              </>
            )}
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {error ? (
          <ErrorBar message={error} onRetry={load} />
        ) : loading ? (
          <div className="space-y-2">
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : skills.length === 0 ? (
          <EmptyState icon={Sparkles} title="暂无技能" desc="点击「初始化内置技能」或「创建技能」开始" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-[180px]">名称</TableHead>
                <TableHead>描述</TableHead>
                <TableHead className="w-[120px]">分类</TableHead>
                <TableHead className="w-[100px] text-center">状态</TableHead>
                <TableHead className="w-[120px] text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {skills.map((s) => (
                <TableRow key={s.id}>
                  <TableCell className="font-medium text-sm">
                    <div className="flex items-center gap-1.5">
                      {s.name}
                      {(s.isBuiltin || s.builtin) && (
                        <Badge variant="outline" className="h-4 text-[9px] px-1 font-normal text-cyan-600 dark:text-cyan-400 border-cyan-500/30">
                          内置
                        </Badge>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground max-w-[300px] truncate">
                    {s.description || '—'}
                  </TableCell>
                  <TableCell>
                    {s.category ? (
                      <Badge variant="outline" className="h-5 text-[10px] px-1.5 font-normal">{s.category}</Badge>
                    ) : (
                      <span className="text-xs text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell className="text-center">
                    {s.enabled === false ? (
                      <Badge variant="outline" className="h-5 text-[10px] px-1.5 font-normal text-amber-600 dark:text-amber-400 border-amber-500/30">
                        已禁用
                      </Badge>
                    ) : (
                      <Badge className="h-5 text-[10px] px-1.5 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-0">
                        启用
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-1">
                      <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={() => openEdit(s)} title="编辑">
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button size="sm" variant="ghost" className="h-7 w-7 p-0 text-rose-500 hover:text-rose-600" onClick={() => handleDelete(s)} title="删除">
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>

      {/* 创建/编辑弹窗 */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? '编辑技能' : '创建技能'}</DialogTitle>
            <DialogDescription className="text-xs">
              技能可被智能体在运行时调用，content 为技能的具体指令内容
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label className="text-xs">名称 *</Label>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="如：代码审查" className="h-9" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">描述</Label>
              <Input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="简要描述技能用途" className="h-9" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">分类</Label>
              <Input value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} placeholder="如：开发、分析、写作" className="h-9" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">标签（逗号分隔）</Label>
              <Input value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} placeholder="如：代码, 审查, 质量" className="h-9" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">内容（技能指令）</Label>
              <Textarea value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} placeholder="技能的具体指令内容..." className="min-h-[120px] font-mono text-xs" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)} className="h-9">取消</Button>
            <Button onClick={handleSave} disabled={saving} className="h-9 gap-1.5">
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {editing ? '保存修改' : '创建'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}

// ====================================================
// Tab 2: MCP 服务器
// ====================================================

// 安全解析 args JSON 字符串为数组（后端存储格式为 JSON string）
function safeParseArgs(args: string): string[] {
  try {
    const parsed = JSON.parse(args)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

interface McpServer {
  id: string
  name: string
  transport: 'stdio' | 'sse' | 'http'
  command?: string
  args?: string[]
  url?: string
  autoConnect?: boolean
  connected?: boolean
  status?: string
}

interface McpTool {
  name: string
  description?: string
  inputSchema?: Record<string, unknown>
}

function McpTab() {
  const role = useCurrentUserRole()
  const isAdmin = role === 'admin'
  const [servers, setServers] = useState<McpServer[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [actioning, setActioning] = useState<string | null>(null) // 正在连接/断开的 server id

  // 添加/编辑弹窗
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<McpServer | null>(null)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({
    name: '',
    transport: 'stdio' as 'stdio' | 'sse' | 'http',
    command: '',
    args: '',
    url: '',
    autoConnect: false,
  })

  // 工具查看弹窗
  const [toolsDialogOpen, setToolsDialogOpen] = useState(false)
  const [toolsLoading, setToolsLoading] = useState(false)
  const [tools, setTools] = useState<McpTool[]>([])
  const [toolsServerName, setToolsServerName] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await api<{ servers: McpServer[] } | McpServer[]>('/api/mcp/servers')
      const raw = Array.isArray(data) ? data : data.servers
      // 后端 args/env 存的是 JSON 字符串，前端需要 parse 成数组才能 .join()
      // connected 字段：后端不直接返回，从 status === 'connected' 推导
      const list = (raw || []).map((s) => ({
        ...s,
        args: typeof s.args === 'string' ? safeParseArgs(s.args) : (s.args || []),
        connected: s.status === 'connected',
      }))
      setServers(list)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const openCreate = () => {
    setEditing(null)
    setForm({ name: '', transport: 'stdio', command: '', args: '', url: '', autoConnect: false })
    setDialogOpen(true)
  }

  const openEdit = (s: McpServer) => {
    setEditing(s)
    setForm({
      name: s.name,
      transport: s.transport,
      command: s.command || '',
      args: (s.args || []).join(' '),
      url: s.url || '',
      autoConnect: !!s.autoConnect,
    })
    setDialogOpen(true)
  }

  const handleSave = async () => {
    if (!form.name.trim()) {
      toast.error('服务器名称必填')
      return
    }
    if (form.transport === 'stdio' && !form.command.trim()) {
      toast.error('stdio 传输方式需要填写命令')
      return
    }
    if (form.transport !== 'stdio' && !form.url.trim()) {
      toast.error('SSE/HTTP 传输方式需要填写 URL')
      return
    }
    setSaving(true)
    try {
      const payload: Record<string, unknown> = {
        name: form.name.trim(),
        transport: form.transport,
        autoConnect: form.autoConnect,
      }
      if (form.transport === 'stdio') {
        payload.command = form.command.trim()
        payload.args = form.args.split(/\s+/).filter(Boolean)
      } else {
        payload.url = form.url.trim()
      }
      if (editing) {
        await api(`/api/mcp/servers/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        })
        toast.success(`服务器「${form.name}」已更新`)
      } else {
        await api('/api/mcp/servers', {
          method: 'POST',
          body: JSON.stringify(payload),
        })
        toast.success(`服务器「${form.name}」已添加`)
      }
      setDialogOpen(false)
      load()
    } catch (e) {
      toast.error('保存失败', { description: (e as Error).message })
    } finally {
      setSaving(false)
    }
  }

  const handleConnect = async (s: McpServer) => {
    setActioning(s.id)
    try {
      await api('/api/mcp/connect', {
        method: 'POST',
        body: JSON.stringify({ id: s.id }),
      })
      toast.success(`「${s.name}」已连接`)
      load()
    } catch (e) {
      toast.error('连接失败', { description: (e as Error).message })
    } finally {
      setActioning(null)
    }
  }

  const handleDisconnect = async (s: McpServer) => {
    setActioning(s.id)
    try {
      await api('/api/mcp/disconnect', {
        method: 'POST',
        body: JSON.stringify({ id: s.id }),
      })
      toast.success(`「${s.name}」已断开`)
      load()
    } catch (e) {
      toast.error('断开失败', { description: (e as Error).message })
    } finally {
      setActioning(null)
    }
  }

  const handleDelete = async (s: McpServer) => {
    if (!confirm(`确认删除服务器「${s.name}」？`)) return
    try {
      await api(`/api/mcp/servers/${s.id}`, { method: 'DELETE' })
      toast.success(`已删除「${s.name}」`)
      load()
    } catch (e) {
      toast.error('删除失败', { description: (e as Error).message })
    }
  }

  const handleViewTools = async (s: McpServer) => {
    setToolsServerName(s.name)
    setToolsDialogOpen(true)
    if (!isAdmin) {
      setTools([])
      setToolsLoading(false)
      return
    }
    setToolsLoading(true)
    setTools([])
    try {
      const data = await api<{ tools: McpTool[] } | McpTool[]>(`/api/mcp/tools?serverName=${encodeURIComponent(s.name)}`)
      const list = Array.isArray(data) ? data : data.tools
      setTools(list || [])
    } catch (e) {
      toast.error('获取工具失败', { description: (e as Error).message })
    } finally {
      setToolsLoading(false)
    }
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <div className="flex h-6 w-6 items-center justify-center rounded bg-cyan-500/15 text-cyan-600 dark:text-cyan-400">
                <Server className="h-3.5 w-3.5" />
              </div>
              MCP 服务器
              <Badge variant="outline" className="h-5 text-[10px] font-normal">{servers.length} 个</Badge>
            </CardTitle>
            <CardDescription className="text-xs mt-1">管理 Model Context Protocol 服务器，扩展智能体工具能力</CardDescription>
          </div>
          {isAdmin && <Button size="sm" onClick={openCreate} className="h-8 text-xs gap-1.5">
            <Plus className="h-3.5 w-3.5" />
            添加服务器
          </Button>}
        </div>
      </CardHeader>
      <CardContent>
        {error ? (
          <ErrorBar message={error} onRetry={load} />
        ) : loading ? (
          <div className="space-y-2">
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : servers.length === 0 ? (
          <EmptyState icon={Server} title="暂无 MCP 服务器" desc="点击「添加服务器」接入 MCP 工具" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-[160px]">名称</TableHead>
                <TableHead className="w-[100px]">传输方式</TableHead>
                <TableHead>URL / 命令</TableHead>
                <TableHead className="w-[100px] text-center">状态</TableHead>
                <TableHead className="w-[200px] text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {servers.map((s) => {
                const isConnected = s.connected || s.status === 'connected'
                return (
                  <TableRow key={s.id}>
                    <TableCell className="font-medium text-sm">{s.name}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className="h-5 text-[10px] px-1.5 font-normal uppercase">{s.transport}</Badge>
                    </TableCell>
                    <TableCell className="text-xs font-mono text-muted-foreground max-w-[280px] truncate">
                      {s.transport === 'stdio' ? `${s.command} ${(s.args || []).join(' ')}` : s.url || '—'}
                    </TableCell>
                    <TableCell className="text-center">
                      {isConnected ? (
                        <Badge className="h-5 text-[10px] px-1.5 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-0">
                          <CheckCircle2 className="h-2.5 w-2.5 mr-0.5" />
                          已连接
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="h-5 text-[10px] px-1.5 font-normal text-muted-foreground">
                          <XCircle className="h-2.5 w-2.5 mr-0.5" />
                          未连接
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1">
                                        {isAdmin && (
                                          <Button
                                            size="sm"
                                            variant="ghost"
                                            className="h-7 w-7 p-0"
                                            onClick={() => handleViewTools(s)}
                                            title="查看工具"
                                          >
                                            <Eye className="h-3.5 w-3.5" />
                                          </Button>
                                        )}
                        {isAdmin && (isConnected ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 w-7 p-0 text-amber-500"
                            onClick={() => handleDisconnect(s)}
                            disabled={actioning === s.id}
                            title="断开"
                          >
                            {actioning === s.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Power className="h-3.5 w-3.5" />}
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 w-7 p-0 text-emerald-500"
                            onClick={() => handleConnect(s)}
                            disabled={actioning === s.id}
                            title="连接"
                          >
                            {actioning === s.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PlugZap className="h-3.5 w-3.5" />}
                          </Button>
                        ))}
                        {isAdmin && <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={() => openEdit(s)} title="编辑">
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>}
                        {isAdmin && <Button size="sm" variant="ghost" className="h-7 w-7 p-0 text-rose-500 hover:text-rose-600" onClick={() => handleDelete(s)} title="删除">
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>}
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>

      {/* 添加/编辑弹窗 */}
      <Dialog open={isAdmin && dialogOpen} onOpenChange={(open) => { if (isAdmin) setDialogOpen(open) }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? '编辑 MCP 服务器' : '添加 MCP 服务器'}</DialogTitle>
            <DialogDescription className="text-xs">
              支持 stdio（本地进程）、SSE、HTTP 三种传输方式
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label className="text-xs">名称 *</Label>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="如：filesystem" className="h-9" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">传输方式</Label>
              <Select value={form.transport} onValueChange={(v) => setForm({ ...form, transport: v as 'stdio' | 'sse' | 'http' })}>
                <SelectTrigger className="h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="stdio">stdio（本地进程）</SelectItem>
                  <SelectItem value="sse">SSE</SelectItem>
                  <SelectItem value="http">HTTP</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {form.transport === 'stdio' ? (
              <>
                <div className="space-y-1.5">
                  <Label className="text-xs">命令 *</Label>
                  <Input value={form.command} onChange={(e) => setForm({ ...form, command: e.target.value })} placeholder="如：npx" className="h-9 font-mono text-xs" />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">参数（空格分隔）</Label>
                  <Input value={form.args} onChange={(e) => setForm({ ...form, args: e.target.value })} placeholder="如：-y @modelcontextprotocol/server-filesystem /tmp" className="h-9 font-mono text-xs" />
                </div>
              </>
            ) : (
              <div className="space-y-1.5">
                <Label className="text-xs">URL *</Label>
                <Input value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://example.com/sse" className="h-9 font-mono text-xs" />
              </div>
            )}
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="autoConnect"
                checked={form.autoConnect}
                onChange={(e) => setForm({ ...form, autoConnect: e.target.checked })}
                className="h-4 w-4 rounded border-border"
              />
              <Label htmlFor="autoConnect" className="text-xs cursor-pointer">自动连接（平台启动时自动连接该服务器）</Label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)} className="h-9">取消</Button>
            <Button onClick={handleSave} disabled={saving} className="h-9 gap-1.5">
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {editing ? '保存修改' : '添加'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 工具查看弹窗 */}
      <Dialog open={toolsDialogOpen} onOpenChange={setToolsDialogOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Wrench className="h-4 w-4 text-cyan-500" />
              {toolsServerName} - 可用工具
            </DialogTitle>
            <DialogDescription className="text-xs">该 MCP 服务器提供的工具列表</DialogDescription>
          </DialogHeader>
          <div className="py-2 max-h-[400px] overflow-y-auto">
            {toolsLoading ? (
              <div className="flex items-center justify-center py-8 gap-2">
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                <span className="text-xs text-muted-foreground">加载中...</span>
              </div>
            ) : tools.length === 0 ? (
              <EmptyState icon={Wrench} title="暂无工具" desc="该服务器未提供工具或未连接" />
            ) : (
              <div className="space-y-2">
                {tools.map((t) => (
                  <div key={t.name} className="rounded-lg border border-border p-3">
                    <div className="flex items-center gap-2">
                      <Wrench className="h-3.5 w-3.5 text-cyan-500 shrink-0" />
                      <span className="text-sm font-medium font-mono">{t.name}</span>
                    </div>
                    {t.description && (
                      <p className="text-xs text-muted-foreground mt-1 ml-5">{t.description}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setToolsDialogOpen(false)} className="h-9">关闭</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}

// ====================================================
// Tab 3: 工具安全（ToolGuard）
// ====================================================
interface ToolGuardRule {
  id: string
  name: string
  toolName: string
  pattern?: string
  action: 'allow' | 'deny' | 'confirm'
  reason?: string
  enabled?: boolean
}

function ToolGuardTab() {
  const role = useCurrentUserRole()
  const isAdmin = role === 'admin'
  const [rules, setRules] = useState<ToolGuardRule[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // 添加弹窗
  const [dialogOpen, setDialogOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({ name: '', toolName: '', pattern: '', action: 'deny' as 'allow' | 'deny' | 'confirm', reason: '' })

  // 测试检查弹窗
  const [checkOpen, setCheckOpen] = useState(false)
  const [checking, setChecking] = useState(false)
  const [checkForm, setCheckForm] = useState({ toolName: '', args: '' })
  const [checkResult, setCheckResult] = useState<{ allowed: boolean; reason?: string; action?: string } | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await api<{ rules: ToolGuardRule[] } | ToolGuardRule[]>('/api/tool-guard/rules')
      const list = Array.isArray(data) ? data : data.rules
      setRules(list || [])
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const openCreate = () => {
    setForm({ name: '', toolName: '', pattern: '', action: 'deny', reason: '' })
    setDialogOpen(true)
  }

  const handleSave = async () => {
    if (!form.name.trim() || !form.toolName.trim()) {
      toast.error('规则名称和工具名必填')
      return
    }
    setSaving(true)
    try {
      await api('/api/tool-guard/rules', {
        method: 'POST',
        body: JSON.stringify({
          name: form.name.trim(),
          toolName: form.toolName.trim(),
          pattern: form.pattern.trim() || undefined,
          action: form.action,
          reason: form.reason.trim() || undefined,
        }),
      })
      toast.success(`规则「${form.name}」已创建`)
      setDialogOpen(false)
      load()
    } catch (e) {
      toast.error('创建失败', { description: (e as Error).message })
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (r: ToolGuardRule) => {
    if (!confirm(`确认删除规则「${r.name}」？`)) return
    try {
      await api(`/api/tool-guard/rules/${r.id}`, { method: 'DELETE' })
      toast.success(`已删除「${r.name}」`)
      load()
    } catch (e) {
      toast.error('删除失败', { description: (e as Error).message })
    }
  }

  const openCheck = () => {
    setCheckForm({ toolName: '', args: '{}' })
    setCheckResult(null)
    setCheckOpen(true)
  }

  const handleCheck = async () => {
    if (!checkForm.toolName.trim()) {
      toast.error('请输入工具名')
      return
    }
    let argsObj: Record<string, unknown> = {}
    try {
      argsObj = JSON.parse(checkForm.args || '{}')
    } catch {
      toast.error('参数必须是合法的 JSON')
      return
    }
    setChecking(true)
    setCheckResult(null)
    try {
      const data = await api<{ allowed: boolean; reason?: string; action?: string; blocked?: boolean }>(
        '/api/tool-guard/check',
        {
          method: 'POST',
          body: JSON.stringify({
            toolName: checkForm.toolName.trim(),
            args: argsObj,
          }),
        }
      )
      setCheckResult({
        allowed: data.allowed ?? !data.blocked,
        reason: data.reason,
        action: data.action,
      })
    } catch (e) {
      toast.error('检查失败', { description: (e as Error).message })
    } finally {
      setChecking(false)
    }
  }

  const actionBadge = (action: string) => {
    if (action === 'allow') return <Badge className="h-5 text-[10px] px-1.5 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-0">允许</Badge>
    if (action === 'confirm') return <Badge className="h-5 text-[10px] px-1.5 bg-amber-500/15 text-amber-600 dark:text-amber-400 border-0">需确认</Badge>
    return <Badge className="h-5 text-[10px] px-1.5 bg-rose-500/15 text-rose-600 dark:text-rose-400 border-0">拒绝</Badge>
  }

  if (!isAdmin) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-2 py-12 text-center">
          <Shield className="h-8 w-8 text-muted-foreground" />
          <div className="text-sm font-medium">仅管理员可管理安全规则</div>
          <div className="text-xs text-muted-foreground">ToolGuard 规则会影响全站工具调用权限，请使用管理员账号登录。</div>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <div className="flex h-6 w-6 items-center justify-center rounded bg-amber-500/15 text-amber-600 dark:text-amber-400">
                <Shield className="h-3.5 w-3.5" />
              </div>
              工具安全（ToolGuard）
              <Badge variant="outline" className="h-5 text-[10px] font-normal">{rules.length} 条规则</Badge>
            </CardTitle>
            <CardDescription className="text-xs mt-1">配置工具调用安全规则，控制智能体对敏感工具的访问</CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={openCheck} className="h-8 text-xs gap-1.5">
              <Play className="h-3.5 w-3.5" />
              测试检查
            </Button>
            {isAdmin && <Button size="sm" onClick={openCreate} className="h-8 text-xs gap-1.5">
              <Plus className="h-3.5 w-3.5" />
              添加规则
            </Button>}
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {error ? (
          <ErrorBar message={error} onRetry={load} />
        ) : loading ? (
          <div className="space-y-2">
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : rules.length === 0 ? (
          <EmptyState icon={Shield} title="暂无安全规则" desc="添加规则以控制工具调用权限" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-[140px]">名称</TableHead>
                <TableHead className="w-[140px]">工具名</TableHead>
                <TableHead className="w-[120px]">匹配模式</TableHead>
                <TableHead className="w-[80px] text-center">动作</TableHead>
                <TableHead>原因</TableHead>
                <TableHead className="w-[80px] text-center">状态</TableHead>
                <TableHead className="w-[80px] text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rules.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="font-medium text-sm">{r.name}</TableCell>
                  <TableCell className="font-mono text-xs">{r.toolName}</TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground">{r.pattern || '*'}</TableCell>
                  <TableCell className="text-center">{actionBadge(r.action)}</TableCell>
                  <TableCell className="text-xs text-muted-foreground max-w-[200px] truncate">{r.reason || '—'}</TableCell>
                  <TableCell className="text-center">
                    {r.enabled === false ? (
                      <Badge variant="outline" className="h-5 text-[10px] px-1.5 font-normal text-amber-600 dark:text-amber-400 border-amber-500/30">禁用</Badge>
                    ) : (
                      <Badge className="h-5 text-[10px] px-1.5 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-0">启用</Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    {isAdmin && <Button size="sm" variant="ghost" className="h-7 w-7 p-0 text-rose-500 hover:text-rose-600" onClick={() => handleDelete(r)} title="删除">
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>

      {/* 添加规则弹窗 */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>添加安全规则</DialogTitle>
            <DialogDescription className="text-xs">
              规则用于控制智能体对特定工具的调用权限
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label className="text-xs">规则名称 *</Label>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="如：禁止删除文件" className="h-9" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">工具名 *</Label>
              <Input value={form.toolName} onChange={(e) => setForm({ ...form, toolName: e.target.value })} placeholder="如：delete_file 或 *（匹配所有）" className="h-9 font-mono text-xs" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">匹配模式（正则，可选）</Label>
              <Input value={form.pattern} onChange={(e) => setForm({ ...form, pattern: e.target.value })} placeholder="如：/tmp/.* 匹配参数中的路径" className="h-9 font-mono text-xs" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">动作</Label>
              <Select value={form.action} onValueChange={(v) => setForm({ ...form, action: v as 'allow' | 'deny' | 'confirm' })}>
                <SelectTrigger className="h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="deny">拒绝（deny）</SelectItem>
                  <SelectItem value="confirm">需确认（confirm）</SelectItem>
                  <SelectItem value="allow">允许（allow）</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">原因</Label>
              <Textarea value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="说明规则的原因..." className="min-h-[60px] text-xs" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)} className="h-9">取消</Button>
            <Button onClick={handleSave} disabled={saving} className="h-9 gap-1.5">
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              创建规则
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 测试检查弹窗 */}
      <Dialog open={checkOpen} onOpenChange={setCheckOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Play className="h-4 w-4 text-amber-500" />
              测试工具检查
            </DialogTitle>
            <DialogDescription className="text-xs">
              输入工具名和参数，模拟检查该调用是否被允许
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label className="text-xs">工具名 *</Label>
              <Input value={checkForm.toolName} onChange={(e) => setCheckForm({ ...checkForm, toolName: e.target.value })} placeholder="如：delete_file" className="h-9 font-mono text-xs" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">参数（JSON）</Label>
              <Textarea value={checkForm.args} onChange={(e) => setCheckForm({ ...checkForm, args: e.target.value })} placeholder='{"path": "/tmp/test.txt"}' className="min-h-[100px] font-mono text-xs" />
            </div>
            {checkResult && (
              <div className={cn(
                'rounded-lg border p-3 flex items-start gap-2',
                checkResult.allowed
                  ? 'bg-emerald-500/5 border-emerald-500/20'
                  : 'bg-rose-500/5 border-rose-500/20'
              )}>
                {checkResult.allowed ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                ) : (
                  <XCircle className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0">
                  <div className={cn(
                    'text-sm font-medium',
                    checkResult.allowed ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                  )}>
                    {checkResult.allowed ? '允许调用' : '已拦截'}
                    {checkResult.action && <span className="ml-1 text-xs opacity-70">（{checkResult.action}）</span>}
                  </div>
                  {checkResult.reason && (
                    <p className="text-xs text-muted-foreground mt-0.5">{checkResult.reason}</p>
                  )}
                </div>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCheckOpen(false)} className="h-9">关闭</Button>
            <Button onClick={handleCheck} disabled={checking} className="h-9 gap-1.5">
              {checking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
              执行检查
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}

// ====================================================
// Tab 4: 任务循环（TaskLoops）
// ====================================================
interface TaskLoop {
  id: string
  agentId?: string
  agentName?: string
  conversationId?: string
  status: 'running' | 'paused' | 'completed' | 'aborted' | 'idle' | string
  currentTurn?: number
  maxTurns?: number
  createdAt?: string
}

function TaskLoopsTab() {
  const [loops, setLoops] = useState<TaskLoop[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [actioning, setActioning] = useState<string | null>(null)

  // 创建弹窗
  const [createOpen, setCreateOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [agents, setAgents] = useState<Array<{ id: string; name: string }>>([])
  const [createForm, setCreateForm] = useState({ agentId: '', conversationId: '', initialInput: '', maxTurns: '10' })

  // Follow Up / Steer 弹窗
  const [msgOpen, setMsgOpen] = useState(false)
  const [msgType, setMsgType] = useState<'follow-up' | 'steer'>('follow-up')
  const [msgLoop, setMsgLoop] = useState<TaskLoop | null>(null)
  const [msgContent, setMsgContent] = useState('')
  const [msgSending, setMsgSending] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await api<{ loops: TaskLoop[] } | TaskLoop[]>('/api/task-loops')
      const list = Array.isArray(data) ? data : data.loops
      setLoops(list || [])
      const agentData = await api<{ agents: Array<{ id: string; name: string }> }>('/api/agents')
      setAgents(agentData.agents || [])
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const handleCreate = async () => {
    if (!createForm.agentId || !createForm.initialInput.trim()) {
      toast.error('请选择智能体并填写首轮目标')
      return
    }
    setSaving(true)
    try {
      await api('/api/task-loops', {
        method: 'POST',
        body: JSON.stringify({
          agentId: createForm.agentId,
          conversationId: createForm.conversationId.trim() || undefined,
          initialInput: createForm.initialInput.trim(),
          maxTurns: parseInt(createForm.maxTurns, 10) || 10,
        }),
      })
      toast.success('任务循环已创建')
      setCreateOpen(false)
      setCreateForm({ agentId: '', conversationId: '', initialInput: '', maxTurns: '10' })
      load()
    } catch (e) {
      toast.error('创建失败', { description: (e as Error).message })
    } finally {
      setSaving(false)
    }
  }

  const openMsg = (loop: TaskLoop, type: 'follow-up' | 'steer') => {
    setMsgLoop(loop)
    setMsgType(type)
    setMsgContent('')
    setMsgOpen(true)
  }

  const handleSendMsg = async () => {
    if (!msgLoop) return
    if (!msgContent.trim()) {
      toast.error('请输入消息内容')
      return
    }
    setMsgSending(true)
    try {
      await api(`/api/task-loops/${msgLoop.id}/${msgType}`, {
        method: 'POST',
        body: JSON.stringify({ message: msgContent.trim() }),
      })
      toast.success(msgType === 'follow-up' ? 'Follow Up 已发送' : 'Steer 已发送')
      setMsgOpen(false)
      load()
    } catch (e) {
      toast.error('发送失败', { description: (e as Error).message })
    } finally {
      setMsgSending(false)
    }
  }

  const handleAbort = async (loop: TaskLoop) => {
    if (!confirm(`确认终止任务循环「${loop.agentName || loop.id}」？`)) return
    setActioning(loop.id)
    try {
      await api(`/api/task-loops/${loop.id}/abort`, { method: 'POST' })
      toast.success('任务循环已终止')
      load()
    } catch (e) {
      toast.error('终止失败', { description: (e as Error).message })
    } finally {
      setActioning(null)
    }
  }

  const handleResume = async (loop: TaskLoop) => {
    setActioning(loop.id)
    try {
      await api(`/api/task-loops/${loop.id}/resume`, { method: 'POST' })
      toast.success('任务循环已从断点继续')
      load()
    } catch (e) {
      toast.error('恢复失败', { description: (e as Error).message })
    } finally {
      setActioning(null)
    }
  }

  const statusBadge = (status: string) => {
    const map: Record<string, { label: string; class: string }> = {
      running: { label: '运行中', class: 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400' },
      paused: { label: '已暂停', class: 'bg-amber-500/15 text-amber-600 dark:text-amber-400' },
      completed: { label: '已完成', class: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' },
      aborted: { label: '已终止', class: 'bg-rose-500/15 text-rose-600 dark:text-rose-400' },
      failed: { label: '失败', class: 'bg-rose-500/15 text-rose-600 dark:text-rose-400' },
      idle: { label: '空闲', class: 'bg-muted text-muted-foreground' },
    }
    const s = map[status] || { label: status, class: 'bg-muted text-muted-foreground' }
    return <Badge className={cn('h-5 text-[10px] px-1.5 border-0', s.class)}>{s.label}</Badge>
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <div className="flex h-6 w-6 items-center justify-center rounded bg-violet-500/15 text-violet-600 dark:text-violet-400">
                <RefreshCw className="h-3.5 w-3.5" />
              </div>
              任务循环（TaskLoops）
              <Badge variant="outline" className="h-5 text-[10px] font-normal">{loops.length} 个</Badge>
            </CardTitle>
            <CardDescription className="text-xs mt-1">管理智能体的多轮任务循环，支持 Follow Up、Steer、断点恢复与终止</CardDescription>
          </div>
          <Button size="sm" onClick={() => setCreateOpen(true)} className="h-8 text-xs gap-1.5">
            <Plus className="h-3.5 w-3.5" />
            新建循环
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {error ? (
          <ErrorBar message={error} onRetry={load} />
        ) : loading ? (
          <div className="space-y-2">
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : loops.length === 0 ? (
          <EmptyState icon={RefreshCw} title="暂无任务循环" desc="点击「新建循环」启动一个多轮任务" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-[160px]">Agent</TableHead>
                <TableHead className="w-[120px] text-center">状态</TableHead>
                <TableHead className="w-[100px] text-center">当前轮次</TableHead>
                <TableHead className="w-[100px] text-center">最大轮次</TableHead>
                <TableHead className="w-[220px] text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loops.map((l) => (
                <TableRow key={l.id}>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <Bot className="h-3.5 w-3.5 text-violet-500 shrink-0" />
                      <span className="text-sm font-medium">{l.agentName || l.agentId || '—'}</span>
                    </div>
                  </TableCell>
                  <TableCell className="text-center">{statusBadge(l.status)}</TableCell>
                  <TableCell className="text-center tabular-nums text-sm">{l.currentTurn ?? 0}</TableCell>
                  <TableCell className="text-center tabular-nums text-sm text-muted-foreground">{l.maxTurns ?? '—'}</TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-1">
                      {['paused', 'failed', 'idle'].includes(l.status) && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 text-[11px] gap-1 text-emerald-600 hover:text-emerald-700"
                          onClick={() => handleResume(l)}
                          disabled={actioning === l.id}
                          title="从断点继续执行"
                        >
                          {actioning === l.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3" />}
                          继续
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 text-[11px] gap-1"
                        onClick={() => openMsg(l, 'follow-up')}
                        disabled={l.status === 'running'}
                        title="追加消息，继续循环"
                      >
                        <Send className="h-3 w-3" />
                        Follow Up
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 text-[11px] gap-1"
                        onClick={() => openMsg(l, 'steer')}
                        disabled={l.status !== 'running'}
                        title="引导当前循环"
                      >
                        <Layers className="h-3 w-3" />
                        Steer
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 w-7 p-0 text-rose-500 hover:text-rose-600"
                        onClick={() => handleAbort(l)}
                        disabled={actioning === l.id || l.status !== 'running'}
                        title="终止循环"
                      >
                        {actioning === l.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <StopCircle className="h-3.5 w-3.5" />}
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>

      {/* 新建循环弹窗 */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>新建任务循环</DialogTitle>
            <DialogDescription className="text-xs">
              为指定智能体创建一个多轮任务循环
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label className="text-xs">执行智能体 *</Label>
              <Select value={createForm.agentId} onValueChange={(value) => setCreateForm({ ...createForm, agentId: value })}>
                <SelectTrigger className="h-9 text-xs"><SelectValue placeholder="选择智能体" /></SelectTrigger>
                <SelectContent>
                  {agents.map((agent) => <SelectItem key={agent.id} value={agent.id}>{agent.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">会话 ID（可选）</Label>
              <Input value={createForm.conversationId} onChange={(e) => setCreateForm({ ...createForm, conversationId: e.target.value })} placeholder="关联的会话 ID" className="h-9 font-mono text-xs" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">首轮目标 *</Label>
              <Textarea
                value={createForm.initialInput}
                onChange={(e) => setCreateForm({ ...createForm, initialInput: e.target.value })}
                placeholder="描述需要持续推进的任务、完成标准或每轮执行目标"
                className="min-h-[96px] text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">最大轮次</Label>
              <Input type="number" min="1" value={createForm.maxTurns} onChange={(e) => setCreateForm({ ...createForm, maxTurns: e.target.value })} className="h-9" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)} className="h-9">取消</Button>
            <Button onClick={handleCreate} disabled={saving} className="h-9 gap-1.5">
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              启动循环
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Follow Up / Steer 弹窗 */}
      <Dialog open={msgOpen} onOpenChange={setMsgOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {msgType === 'follow-up' ? <Send className="h-4 w-4 text-cyan-500" /> : <Layers className="h-4 w-4 text-violet-500" />}
              {msgType === 'follow-up' ? 'Follow Up' : 'Steer'}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {msgType === 'follow-up'
                ? '追加消息，让智能体继续执行新的轮次'
                : '向正在运行的循环注入引导消息，调整执行方向'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="rounded-md bg-muted/40 p-2 text-xs text-muted-foreground">
              目标循环：<span className="font-mono">{msgLoop?.agentName || msgLoop?.id}</span>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">消息内容 *</Label>
              <Textarea
                value={msgContent}
                onChange={(e) => setMsgContent(e.target.value)}
                placeholder={msgType === 'follow-up' ? '输入追加的消息...' : '输入引导指令...'}
                className="min-h-[120px] text-sm"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                    handleSendMsg()
                  }
                }}
              />
              <p className="text-[10px] text-muted-foreground">Ctrl/⌘ + Enter 快速发送</p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMsgOpen(false)} className="h-9">取消</Button>
            <Button onClick={handleSendMsg} disabled={msgSending} className="h-9 gap-1.5">
              {msgSending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
              发送
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}

// ====================================================
// Tab 5: 子智能体（Subagents）
// ====================================================
interface Subagent {
  id: string
  parentAgentId?: string
  parentAgentName?: string
  subagentType?: string
  task?: string
  status?: string
  result?: string
  createdAt?: string
}

function SubagentsTab() {
  const [subagents, setSubagents] = useState<Subagent[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [actioning, setActioning] = useState<string | null>(null)
  const [parentFilter, setParentFilter] = useState('')
  const [agents, setAgents] = useState<Array<{ id: string; name: string }>>([])

  // 创建弹窗
  const [createOpen, setCreateOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [createForm, setCreateForm] = useState({ parentAgentId: '', subagentType: '', task: '' })

  // 详情弹窗
  const [detailOpen, setDetailOpen] = useState(false)
  const [detail, setDetail] = useState<Subagent | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const query = parentFilter ? `?parentAgentId=${encodeURIComponent(parentFilter)}` : ''
      const data = await api<{ subagents: Subagent[] } | Subagent[]>(`/api/subagents${query}`)
      const list = Array.isArray(data) ? data : data.subagents
      setSubagents(list || [])
      const agentData = await api<{ agents: Array<{ id: string; name: string }> }>('/api/agents')
      setAgents(agentData.agents || [])
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [parentFilter])

  useEffect(() => {
    if (!subagents.some((task) => task.status === 'running')) return
    const timer = setTimeout(load, 3000)
    return () => clearTimeout(timer)
  }, [subagents, load])

  useEffect(() => {
    load()
  }, [load])

  const handleCreate = async () => {
    if (!createForm.parentAgentId || !createForm.subagentType.trim() || !createForm.task.trim()) {
      toast.error('父智能体、子智能体类型和任务均必填')
      return
    }
    setSaving(true)
    try {
      await api('/api/subagents', {
        method: 'POST',
        body: JSON.stringify({
          parentAgentId: createForm.parentAgentId.trim(),
          subagentType: createForm.subagentType.trim(),
          task: createForm.task.trim(),
          autoExecute: false,
        }),
      })
      toast.success('子任务已创建，可点击执行按钮运行')
      setCreateOpen(false)
      setCreateForm({ parentAgentId: '', subagentType: '', task: '' })
      load()
    } catch (e) {
      toast.error('创建失败', { description: (e as Error).message })
    } finally {
      setSaving(false)
    }
  }

  const handleExecute = async (s: Subagent) => {
    setActioning(s.id)
    try {
      await api(`/api/subagents/${s.id}`, { method: 'POST' })
      toast.success('子智能体执行完成')
      load()
    } catch (e) {
      toast.error('执行失败', { description: (e as Error).message })
    } finally {
      setActioning(null)
    }
  }

  const handleViewDetail = (s: Subagent) => {
    setDetail(s)
    setDetailOpen(true)
  }

  const statusBadge = (status?: string) => {
    if (!status) return <span className="text-xs text-muted-foreground">—</span>
    const map: Record<string, string> = {
      pending: 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
      running: 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400',
      completed: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
      failed: 'bg-rose-500/15 text-rose-600 dark:text-rose-400',
    }
    return <Badge className={cn('h-5 text-[10px] px-1.5 border-0', map[status] || 'bg-muted text-muted-foreground')}>{status}</Badge>
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <div className="flex h-6 w-6 items-center justify-center rounded bg-teal-500/15 text-teal-600 dark:text-teal-400">
                <Bot className="h-3.5 w-3.5" />
              </div>
              子智能体（Subagents）
              <Badge variant="outline" className="h-5 text-[10px] font-normal">{subagents.length} 个</Badge>
            </CardTitle>
            <CardDescription className="text-xs mt-1">管理由父智能体派生的子智能体任务</CardDescription>
          </div>
          <Button size="sm" onClick={() => setCreateOpen(true)} className="h-8 text-xs gap-1.5">
            <Plus className="h-3.5 w-3.5" />
            创建子智能体
          </Button>
        </div>
        {/* 父 Agent 筛选 */}
        <div className="flex items-center gap-2 mt-2">
          <Select value={parentFilter || 'all'} onValueChange={(value) => setParentFilter(value === 'all' ? '' : value)}>
            <SelectTrigger className="h-8 w-56 text-xs"><SelectValue placeholder="全部父智能体" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部父智能体</SelectItem>
              {agents.map((agent) => <SelectItem key={agent.id} value={agent.id}>{agent.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Button size="sm" variant="outline" onClick={load} className="h-8 text-xs gap-1.5">
            <RefreshCw className="h-3 w-3" />
            刷新
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {error ? (
          <ErrorBar message={error} onRetry={load} />
        ) : loading ? (
          <div className="space-y-2">
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : subagents.length === 0 ? (
          <EmptyState icon={Bot} title="暂无子智能体" desc="创建子智能体以委派子任务" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-[140px]">父 Agent</TableHead>
                <TableHead className="w-[120px]">子 Agent 类型</TableHead>
                <TableHead>任务</TableHead>
                <TableHead className="w-[100px] text-center">状态</TableHead>
                <TableHead className="max-w-[200px]">结果</TableHead>
                <TableHead className="w-[120px] text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {subagents.map((s) => (
                <TableRow key={s.id}>
                  <TableCell className="text-sm">{s.parentAgentName || s.parentAgentId || '—'}</TableCell>
                  <TableCell>
                    <Badge variant="outline" className="h-5 text-[10px] px-1.5 font-normal">{s.subagentType || '—'}</Badge>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground max-w-[240px] truncate">{s.task || '—'}</TableCell>
                  <TableCell className="text-center">{statusBadge(s.status)}</TableCell>
                  <TableCell className="text-xs text-muted-foreground max-w-[200px] truncate">{s.result || '—'}</TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 w-7 p-0"
                        onClick={() => handleExecute(s)}
                        disabled={actioning === s.id}
                        title="执行"
                      >
                        {actioning === s.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                      </Button>
                      <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={() => handleViewDetail(s)} title="查看详情">
                        <Eye className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>

      {/* 创建弹窗 */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>创建子智能体</DialogTitle>
            <DialogDescription className="text-xs">
              由父智能体派生子智能体执行委派任务
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label className="text-xs">父智能体 *</Label>
              <Select value={createForm.parentAgentId} onValueChange={(value) => setCreateForm({ ...createForm, parentAgentId: value })}>
                <SelectTrigger className="h-9 text-xs"><SelectValue placeholder="选择父智能体" /></SelectTrigger>
                <SelectContent>
                  {agents.map((agent) => <SelectItem key={agent.id} value={agent.id}>{agent.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">子智能体类型 *</Label>
              <Input value={createForm.subagentType} onChange={(e) => setCreateForm({ ...createForm, subagentType: e.target.value })} placeholder="如：researcher、coder、reviewer" className="h-9" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">任务 *</Label>
              <Textarea value={createForm.task} onChange={(e) => setCreateForm({ ...createForm, task: e.target.value })} placeholder="描述子智能体需要完成的任务..." className="min-h-[100px] text-sm" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)} className="h-9">取消</Button>
            <Button onClick={handleCreate} disabled={saving} className="h-9 gap-1.5">
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              创建
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 详情弹窗 */}
      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Eye className="h-4 w-4 text-teal-500" />
              子智能体详情
            </DialogTitle>
            <DialogDescription className="text-xs">
              ID: <span className="font-mono">{detail?.id}</span>
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-md bg-muted/40 p-2.5">
                <div className="text-[10px] text-muted-foreground">父 Agent</div>
                <div className="text-sm font-medium mt-0.5">{detail?.parentAgentName || detail?.parentAgentId || '—'}</div>
              </div>
              <div className="rounded-md bg-muted/40 p-2.5">
                <div className="text-[10px] text-muted-foreground">类型</div>
                <div className="text-sm font-medium mt-0.5">{detail?.subagentType || '—'}</div>
              </div>
              <div className="rounded-md bg-muted/40 p-2.5">
                <div className="text-[10px] text-muted-foreground">状态</div>
                <div className="mt-0.5">{statusBadge(detail?.status)}</div>
              </div>
              <div className="rounded-md bg-muted/40 p-2.5">
                <div className="text-[10px] text-muted-foreground">创建时间</div>
                <div className="text-sm font-medium mt-0.5">{detail?.createdAt ? new Date(detail.createdAt).toLocaleString('zh-CN') : '—'}</div>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">任务</Label>
              <div className="rounded-md bg-muted/40 p-2.5 text-sm">{detail?.task || '—'}</div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">执行结果</Label>
              <div className="rounded-md bg-muted/40 p-2.5 text-sm font-mono text-xs max-h-[200px] overflow-y-auto whitespace-pre-wrap">
                {detail?.result || '暂无结果'}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDetailOpen(false)} className="h-9">关闭</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}

// ====================================================
// 主组件
// ====================================================
export function AgentPlatformView() {
  const [activeTab, setActiveTab] = useState('skills')

  // Tab 元数据
  const tabs = [
    { value: 'skills', label: '技能管理', icon: Sparkles, gradient: 'from-emerald-500 to-teal-600' },
    { value: 'mcp', label: 'MCP 服务器', icon: Server, gradient: 'from-cyan-500 to-blue-500' },
    { value: 'toolguard', label: '工具安全', icon: Shield, gradient: 'from-amber-500 to-orange-500' },
    { value: 'taskloops', label: '任务循环', icon: RefreshCw, gradient: 'from-violet-500 to-purple-600' },
    { value: 'subagents', label: '子智能体', icon: Bot, gradient: 'from-teal-500 to-cyan-600' },
  ]

  return (
    <div className="space-y-5 max-w-5xl pb-12">
      {/* 顶部标题 */}
      <div>
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-violet-500 to-purple-600 text-white shadow-sm">
            <Layers className="h-4 w-4" />
          </div>
          <h2 className="text-2xl font-bold tracking-tight">智能体平台</h2>
          <Badge variant="outline" className="font-mono text-[10px]">综合管理</Badge>
        </div>
        <p className="text-xs text-muted-foreground mt-1 ml-10">
          集中管理技能、MCP 服务器、工具安全、任务循环与子智能体
        </p>
      </div>

      {/* Tab 切换 */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="h-auto flex-wrap">
          {tabs.map((t) => {
            const Icon = t.icon
            return (
              <TabsTrigger key={t.value} value={t.value} className="gap-1.5">
                <Icon className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{t.label}</span>
              </TabsTrigger>
            )
          })}
        </TabsList>

        <TabsContent value="skills">
          <SkillsTab />
        </TabsContent>
        <TabsContent value="mcp">
          <McpTab />
        </TabsContent>
        <TabsContent value="toolguard">
          <ToolGuardTab />
        </TabsContent>
        <TabsContent value="taskloops">
          <TaskLoopsTab />
        </TabsContent>
        <TabsContent value="subagents">
          <SubagentsTab />
        </TabsContent>
      </Tabs>
    </div>
  )
}
