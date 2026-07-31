'use client'

// ====================================================
// 知识库管理视图
// 功能：列表展示、搜索筛选、新建/编辑/删除、文件上传、Markdown 编辑
// 使用 Monaco 编辑器进行 markdown 内容编辑
// ====================================================

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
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
import { MonacoEditor } from '@/components/monaco-editor'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {
  BookOpen,
  Search,
  Plus,
  Upload,
  Trash2,
  Save,
  FileText,
  Clock,
  Tag,
  Link as LinkIcon,
  Loader2,
  Inbox,
  Pencil,
  X,
  ChevronLeft,
  ChevronRight,
  Archive,
  RefreshCcw,
} from 'lucide-react'

// ---------- 类型定义 ----------
interface KnowledgeItem {
  id: string
  title: string
  description: string
  category: string
  tags: string
  content: string
  summary: string
  source: string
  sourceUrl: string | null
  wordCount: number
  status: string
  agentId: string | null
  createdAt: string
  updatedAt: string
}

interface ListResponse {
  items: KnowledgeItem[]
  total: number
  page?: number
  pageSize?: number
}

interface ItemResponse {
  item: KnowledgeItem
}

// ---------- 分类配置 ----------
interface CategoryMeta {
  label: string
  badge: string
  dot: string
}

const CATEGORY_CONFIG: Record<string, CategoryMeta> = {
  general: {
    label: '通用',
    badge: 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border-0',
    dot: 'bg-blue-500',
  },
  news: {
    label: '新闻',
    badge: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-0',
    dot: 'bg-emerald-500',
  },
  paper: {
    label: '论文',
    badge: 'bg-violet-500/15 text-violet-600 dark:text-violet-400 border-0',
    dot: 'bg-violet-500',
  },
  note: {
    label: '笔记',
    badge: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-0',
    dot: 'bg-amber-500',
  },
  'ai-evolution': {
    label: 'AI进化论',
    badge: 'bg-orange-500/15 text-orange-600 dark:text-orange-400 border-0',
    dot: 'bg-orange-500',
  },
}

// 分类筛选选项
const CATEGORY_OPTIONS = [
  { value: 'all', label: '全部' },
  { value: 'general', label: '通用' },
  { value: 'news', label: '新闻' },
  { value: 'paper', label: '论文' },
  { value: 'note', label: '笔记' },
  { value: 'ai-evolution', label: 'AI进化论' },
]

// 来源标签映射
const SOURCE_LABELS: Record<string, string> = {
  manual: '手动',
  upload: '上传',
  api: 'API',
}

// ---------- 工具函数 ----------
// 相对时间格式化
function formatRelativeTime(input: string): string {
  if (!input) return '未知时间'
  const d = new Date(input)
  if (isNaN(d.getTime())) return '未知时间'
  const diff = Date.now() - d.getTime()
  const sec = Math.floor(diff / 1000)
  if (sec < 60) return '刚刚'
  const min = Math.floor(sec / 60)
  if (min < 60) return `${min} 分钟前`
  const hr = Math.floor(min / 60)
  if (hr < 24) return `${hr} 小时前`
  const day = Math.floor(hr / 24)
  if (day < 30) return `${day} 天前`
  const month = Math.floor(day / 30)
  if (month < 12) return `${month} 个月前`
  return `${Math.floor(month / 12)} 年前`
}

// ====================================================
// 主视图
// ====================================================
export function KnowledgeView() {
  const [items, setItems] = useState<KnowledgeItem[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState<string>('all')
  const [status, setStatus] = useState<string>('active')
  const [page, setPage] = useState(1)
  const [pageSize] = useState(20)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [agents, setAgents] = useState<{ id: string; name: string }[]>([])

  const totalPages = Math.max(1, Math.ceil(total / pageSize))

  // 拉取 Agent 列表（用于创建时选择关联 Agent）
  useEffect(() => {
    api<{ agents: { id: string; name: string }[] }>('/api/agents')
      .then((res) => setAgents(res.agents.map((a) => ({ id: a.id, name: a.name }))))
      .catch(() => {})
  }, [])

  // 拉取列表
  const fetchList = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (category !== 'all') params.set('category', category)
      if (search.trim()) params.set('search', search.trim())
      if (status !== 'all') params.set('status', status)
      params.set('page', String(page))
      params.set('pageSize', String(pageSize))
      const data = await api<ListResponse>(`/api/knowledge?${params.toString()}`)
      setItems(data.items || [])
      setTotal(data.total || 0)
    } catch (e) {
      toast.error('加载知识库失败', { description: (e as Error).message })
    } finally {
      setLoading(false)
    }
  }, [category, search, status, page, pageSize])

  useEffect(() => {
    fetchList()
  }, [fetchList])

  // 搜索防抖
  useEffect(() => {
    setPage(1)
    const t = setTimeout(fetchList, 300)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search])

  // 分类/状态变更时回到第 1 页
  useEffect(() => { setPage(1) }, [category, status])

  // 当前选中的条目
  const selectedItem = useMemo(
    () => items.find((i) => i.id === selectedId) || null,
    [items, selectedId]
  )

  // 新建成功回调
  const handleCreated = (item: KnowledgeItem) => {
    setItems((prev) => [item, ...prev])
    setSelectedId(item.id)
    setCreateOpen(false)
    toast.success('知识库条目已创建')
  }

  // 更新成功回调
  const handleUpdated = (item: KnowledgeItem) => {
    setItems((prev) => prev.map((i) => (i.id === item.id ? item : i)))
    toast.success('已保存')
  }

  // 删除确认
  const handleDelete = async () => {
    if (!deleteId) return
    try {
      await api(`/api/knowledge/${deleteId}`, { method: 'DELETE' })
      setItems((prev) => prev.filter((i) => i.id !== deleteId))
      if (selectedId === deleteId) setSelectedId(null)
      toast.success('已删除')
    } catch (e) {
      toast.error('删除失败', { description: (e as Error).message })
    } finally {
      setDeleteId(null)
    }
  }

  return (
    <div className="space-y-6">
      {/* 顶部标题区 */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-blue-500 to-indigo-600 text-white shadow-sm">
              <BookOpen className="h-4 w-4" />
            </div>
            <h2 className="text-2xl font-bold tracking-tight">知识库</h2>
            <Badge variant="outline" className="font-mono text-[10px]">
              {total} 条
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            管理可被智能体检索的知识文档，支持 Markdown 编辑与文件上传
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button onClick={() => setCreateOpen(true)} className="bg-gradient-to-br from-blue-500 to-indigo-600 text-white">
            <Plus className="h-4 w-4 mr-1.5" />
            新建
          </Button>
        </div>
      </div>

      {/* 工具栏：搜索 + 分类筛选 + 状态筛选 + 上传 */}
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索标题、内容、标签…"
            className="h-9 pl-9"
          />
        </div>
        <Select value={category} onValueChange={setCategory}>
          <SelectTrigger className="w-full sm:w-32 h-9">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {CATEGORY_OPTIONS.map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>
                {opt.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={status} onValueChange={(v) => { setStatus(v); setPage(1) }}>
          <SelectTrigger className="w-full sm:w-28 h-9">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="active">活跃</SelectItem>
            <SelectItem value="archived">已归档</SelectItem>
            <SelectItem value="all">全部</SelectItem>
          </SelectContent>
        </Select>
        <UploadButton onUploaded={handleCreated} agentId="" />
      </div>

      {/* 主体：左右分栏 */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* 左侧：列表 */}
        <div className="lg:col-span-5 xl:col-span-4">
          {loading ? (
            <div className="space-y-2">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} className="h-24" />
              ))}
            </div>
          ) : items.length === 0 ? (
            <Card className="border-dashed">
              <CardContent className="flex flex-col items-center justify-center gap-3 py-16 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-500/15 to-indigo-500/10 text-blue-600 dark:text-blue-400">
                  <Inbox className="h-7 w-7" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-medium">
                    {search || category !== 'all' ? '未找到匹配的知识' : '暂无知识库条目'}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {search || category !== 'all'
                      ? '尝试调整搜索词或筛选条件'
                      : '点击「新建」或「上传」添加知识文档'}
                  </p>
                </div>
              </CardContent>
            </Card>
          ) : (
            <ScrollArea className="h-[calc(100vh-280px)] min-h-[400px] pr-2">
              <div className="space-y-2">
                {items.map((item, idx) => {
                                  const cat = CATEGORY_CONFIG[item.category] || CATEGORY_CONFIG.general
                                  const isSelected = item.id === selectedId
                                  const isArchived = item.status === 'archived'
                                  return (
                                    <div
                                      key={item.id}
                                      onClick={() => setSelectedId(item.id)}
                                      className={cn(
                                        'group cursor-pointer rounded-xl border bg-card/50 p-3 transition-all hover:border-blue-500/40 hover:shadow-sm stagger-in',
                                        isSelected ? 'border-blue-500/60 ring-1 ring-blue-500/30 bg-blue-500/5' : 'border-border',
                                        isArchived && 'opacity-60'
                                      )}
                                      style={{ animationDelay: `${Math.min(idx * 30, 300)}ms` }}
                                    >
                                      {/* 标题行 */}
                                      <div className="flex items-start justify-between gap-2 mb-1.5">
                                        <h3 className="text-sm font-semibold leading-snug line-clamp-1 flex-1">
                                          {item.title}
                                        </h3>
                                        <div className="flex items-center gap-1 shrink-0">
                                          {isArchived && (
                                            <Badge className="h-5 text-[10px] px-1.5 font-medium bg-gray-400/15 text-gray-500 dark:text-gray-400 border-0">
                                              已归档
                                            </Badge>
                                          )}
                                          <Badge className={cn('h-5 text-[10px] px-1.5 font-medium', cat.badge)}>
                                            {cat.label}
                                          </Badge>
                                        </div>
                                      </div>
                      {/* 摘要 */}
                      <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed mb-2">
                        {item.summary || item.description || '暂无摘要'}
                      </p>
                      {/* 元信息 */}
                      <div className="flex items-center gap-3 text-[10px] text-muted-foreground">
                        <span className="flex items-center gap-0.5">
                          <Clock className="h-2.5 w-2.5" />
                          {formatRelativeTime(item.updatedAt)}
                        </span>
                        <span className="flex items-center gap-0.5">
                          <FileText className="h-2.5 w-2.5" />
                          {item.wordCount} 字
                        </span>
                        {item.tags && (
                          <span className="flex items-center gap-0.5 truncate">
                            <Tag className="h-2.5 w-2.5" />
                            <span className="truncate">{item.tags.split(/[,，]/)[0]}</span>
                          </span>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </ScrollArea>
          )}
        </div>

        {/* 右侧：详情/编辑区 */}
        <div className="lg:col-span-7 xl:col-span-8">
          {selectedItem ? (
            <DetailPanel
              key={selectedItem.id}
              item={selectedItem}
              onUpdated={handleUpdated}
              onDelete={(id) => setDeleteId(id)}
            />
          ) : (
            <Card className="border-dashed h-full min-h-[400px]">
              <CardContent className="flex flex-col items-center justify-center gap-3 h-full text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-500/15 to-indigo-500/10 text-blue-600 dark:text-blue-400">
                  <BookOpen className="h-7 w-7" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-medium">选择左侧条目查看详情</p>
                  <p className="text-xs text-muted-foreground">或点击「新建」创建知识库条目</p>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      {/* 分页 */}
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </Button>
          <span className="text-xs text-muted-foreground px-2">
            {page} / {totalPages} 页（共 {total} 条）
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => p + 1)}
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      )}

      {/* 新建对话框 */}
      <CreateDialog open={createOpen} onOpenChange={setCreateOpen} onCreated={handleCreated} agents={agents} />

      {/* 删除确认 */}
      <AlertDialog open={!!deleteId} onOpenChange={(open) => !open && setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认删除该知识库条目？</AlertDialogTitle>
            <AlertDialogDescription>
              此操作将永久删除该条目，且不可恢复。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              确认删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

// ====================================================
// 详情/编辑面板
// ====================================================
function DetailPanel({
  item,
  onUpdated,
  onDelete,
}: {
  item: KnowledgeItem
  onUpdated: (item: KnowledgeItem) => void
  onDelete: (id: string) => void
}) {
  const [editing, setEditing] = useState(false)
  const [title, setTitle] = useState(item.title)
  const [description, setDescription] = useState(item.description)
  const [category, setCategory] = useState(item.category)
  const [tags, setTags] = useState(item.tags)
  const [sourceUrl, setSourceUrl] = useState(item.sourceUrl || '')
  const [content, setContent] = useState(item.content)
  const [saving, setSaving] = useState(false)
  const [hasChange, setHasChange] = useState(false)

  // 切换条目时重置状态
  useEffect(() => {
    setTitle(item.title)
    setDescription(item.description)
    setCategory(item.category)
    setTags(item.tags)
    setSourceUrl(item.sourceUrl || '')
    setContent(item.content)
    setEditing(false)
    setHasChange(false)
  }, [item.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // 监听变更
  useEffect(() => {
    if (!editing) return
    const changed =
      title !== item.title ||
      description !== item.description ||
      category !== item.category ||
      tags !== item.tags ||
      sourceUrl !== (item.sourceUrl || '') ||
      content !== item.content
    setHasChange(changed)
  }, [title, description, category, tags, sourceUrl, content, editing, item])

  const cat = CATEGORY_CONFIG[item.category] || CATEGORY_CONFIG.general

  // 保存
  const handleSave = async () => {
    if (!title.trim()) {
      toast.error('标题不能为空')
      return
    }
    setSaving(true)
    try {
      const res = await api<ItemResponse>(`/api/knowledge/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: title.trim(),
          description,
          category,
          tags,
          sourceUrl,
          content,
        }),
      })
      onUpdated(res.item)
      setEditing(false)
      setHasChange(false)
    } catch (e) {
      toast.error('保存失败', { description: (e as Error).message })
    } finally {
      setSaving(false)
    }
  }

  // 取消编辑
  const handleCancel = () => {
    setTitle(item.title)
    setDescription(item.description)
    setCategory(item.category)
    setTags(item.tags)
    setSourceUrl(item.sourceUrl || '')
    setContent(item.content)
    setEditing(false)
    setHasChange(false)
  }

  return (
    <Card className="h-full">
      <CardContent className="p-5 space-y-4">
        {/* 顶部操作栏 */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Badge className={cn('h-6 text-[11px] px-2 font-medium', cat.badge)}>
              {cat.label}
            </Badge>
            <span className="text-xs text-muted-foreground flex items-center gap-1">
              <Clock className="h-3 w-3" />
              {formatRelativeTime(item.updatedAt)}
            </span>
            <span className="text-xs text-muted-foreground flex items-center gap-1">
              <FileText className="h-3 w-3" />
              {item.wordCount} 字
            </span>
            <span className="text-xs text-muted-foreground">
              来源：{SOURCE_LABELS[item.source] || item.source}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {editing ? (
              <>
                <Button size="sm" variant="outline" onClick={handleCancel} disabled={saving}>
                  <X className="h-3.5 w-3.5 mr-1" />
                  取消
                </Button>
                <Button
                  size="sm"
                  onClick={handleSave}
                  disabled={saving || !hasChange}
                  className="bg-blue-600 text-white hover:bg-blue-700"
                >
                  {saving ? (
                    <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5 mr-1" />
                  )}
                  保存
                </Button>
              </>
            ) : (
              <>
                {item.status === 'archived' ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className="border-emerald-500/30 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10"
                    onClick={async () => {
                      try {
                        const res = await api<ItemResponse>(`/api/knowledge/${item.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ status: 'active' }),
                        })
                        onUpdated(res.item)
                        toast.success('已恢复为活跃状态')
                      } catch (e) {
                        toast.error('恢复失败', { description: (e as Error).message })
                      }
                    }}
                  >
                    <RefreshCcw className="h-3.5 w-3.5 mr-1" />
                    恢复
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    className="border-amber-500/30 text-amber-600 dark:text-amber-400 hover:bg-amber-500/10"
                    onClick={async () => {
                      try {
                        const res = await api<ItemResponse>(`/api/knowledge/${item.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ status: 'archived' }),
                        })
                        onUpdated(res.item)
                        toast.success('已归档')
                      } catch (e) {
                        toast.error('归档失败', { description: (e as Error).message })
                      }
                    }}
                  >
                    <Archive className="h-3.5 w-3.5 mr-1" />
                    归档
                  </Button>
                )}
                <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
                  <Pencil className="h-3.5 w-3.5 mr-1" />
                  编辑
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                  onClick={() => onDelete(item.id)}
                >
                  <Trash2 className="h-3.5 w-3.5 mr-1" />
                  删除
                </Button>
              </>
            )}
          </div>
        </div>

        {editing ? (
          // 编辑模式
          <div className="space-y-3">
            {/* 标题 */}
            <div>
              <label className="text-xs text-muted-foreground mb-1 block">标题</label>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="输入标题…"
                className="h-9"
              />
            </div>
            {/* 描述 */}
            <div>
              <label className="text-xs text-muted-foreground mb-1 block">描述</label>
              <Input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="一句话描述…"
                className="h-9"
              />
            </div>
            {/* 分类 + 标签 + 来源链接 */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-xs text-muted-foreground mb-1 block">分类</label>
                <Select value={category} onValueChange={setCategory}>
                  <SelectTrigger className="h-9 w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="general">通用</SelectItem>
                    <SelectItem value="news">新闻</SelectItem>
                    <SelectItem value="paper">论文</SelectItem>
                    <SelectItem value="note">笔记</SelectItem>
                    <SelectItem value="ai-evolution">AI进化论</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="text-xs text-muted-foreground mb-1 block">标签（逗号分隔）</label>
                <Input
                  value={tags}
                  onChange={(e) => setTags(e.target.value)}
                  placeholder="如：AI,Agent"
                  className="h-9"
                />
              </div>
              <div>
                <label className="text-xs text-muted-foreground mb-1 block">来源链接</label>
                <Input
                  value={sourceUrl}
                  onChange={(e) => setSourceUrl(e.target.value)}
                  placeholder="https://…"
                  className="h-9"
                />
              </div>
            </div>
            {/* Markdown 编辑器 */}
            <div>
              <label className="text-xs text-muted-foreground mb-1 block">内容（Markdown）</label>
              <div className="rounded-md border border-input overflow-hidden">
                <MonacoEditor
                  value={content}
                  onChange={setContent}
                  language="markdown"
                  height="400px"
                />
              </div>
            </div>
          </div>
        ) : (
          // 查看模式
          <div className="space-y-3">
            {/* 标题 */}
            <h2 className="text-xl font-bold tracking-tight">{item.title}</h2>
            {/* 描述 */}
            {item.description && (
              <p className="text-sm text-muted-foreground">{item.description}</p>
            )}
            {/* 元信息 */}
            <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
              {item.tags && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  <Tag className="h-3 w-3" />
                  {item.tags
                    .split(/[,，]/)
                    .filter(Boolean)
                    .map((tag, i) => (
                      <span
                        key={i}
                        className="px-1.5 py-0.5 rounded bg-muted text-[10px]"
                      >
                        {tag.trim()}
                      </span>
                    ))}
                </div>
              )}
              {item.sourceUrl && (
                <a
                  href={item.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline"
                >
                  <LinkIcon className="h-3 w-3" />
                  <span className="max-w-[200px] truncate">来源链接</span>
                </a>
              )}
            </div>
            {/* 内容预览 */}
            <div className="rounded-md border border-border bg-muted/30 p-4">
              <div className="text-xs text-muted-foreground mb-2 flex items-center gap-1">
                <FileText className="h-3 w-3" />
                内容预览
              </div>
              <div className="prose prose-sm dark:prose-invert max-w-none text-sm leading-relaxed">
                {item.content ? <ReactMarkdown remarkPlugins={[remarkGfm]}>{item.content}</ReactMarkdown> : '（暂无内容）'}
              </div>
            </div>
            {/* 摘要 */}
            {item.summary && (
              <div className="rounded-md border border-blue-500/20 bg-blue-500/5 p-3">
                <div className="text-xs text-muted-foreground mb-1">自动摘要</div>
                <p className="text-xs leading-relaxed">{item.summary}</p>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

// ====================================================
// 新建对话框
// ====================================================
function CreateDialog({
  open,
  onOpenChange,
  onCreated,
  agents,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated: (item: KnowledgeItem) => void
  agents: { id: string; name: string }[]
}) {
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState('general')
  const [tags, setTags] = useState('')
  const [content, setContent] = useState('')
  const [agentId, setAgentId] = useState('')
  const [creating, setCreating] = useState(false)

  // 重置表单
  useEffect(() => {
    if (open) {
      setTitle('')
      setDescription('')
      setCategory('general')
      setTags('')
      setContent('')
      setAgentId('')
    }
  }, [open])

  const handleSubmit = async () => {
    if (!title.trim()) {
      toast.error('标题不能为空')
      return
    }
    if (!content.trim()) {
      toast.error('内容不能为空')
      return
    }
    setCreating(true)
    try {
      const res = await api<ItemResponse>('/api/knowledge', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim(),
          category,
          tags: tags.trim(),
          content,
          source: 'manual',
          agentId: agentId || undefined,
        }),
      })
      onCreated(res.item)
    } catch (e) {
      toast.error('创建失败', { description: (e as Error).message })
    } finally {
      setCreating(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !creating && onOpenChange(v)}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>新建知识库条目</DialogTitle>
          <DialogDescription>填写标题、分类和 Markdown 内容</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {/* 标题 */}
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">标题</label>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="输入标题…"
              className="h-9"
            />
          </div>
          {/* 描述 */}
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">描述</label>
            <Input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="输入简短描述（可选）…"
              className="h-9"
            />
          </div>
          {/* 分类 + 标签 */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-muted-foreground mb-1 block">分类</label>
              <Select value={category} onValueChange={setCategory}>
                <SelectTrigger className="h-9 w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="general">通用</SelectItem>
                  <SelectItem value="news">新闻</SelectItem>
                  <SelectItem value="paper">论文</SelectItem>
                  <SelectItem value="note">笔记</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-xs text-muted-foreground mb-1 block">标签（逗号分隔）</label>
              <Input
                value={tags}
                onChange={(e) => setTags(e.target.value)}
                placeholder="如：AI,Agent"
                className="h-9"
              />
            </div>
          </div>
          {/* 关联 Agent */}
          {agents.length > 0 && (
            <div>
              <label className="text-xs text-muted-foreground mb-1 block">关联智能体（可选）</label>
              <Select value={agentId || 'global'} onValueChange={(value) => setAgentId(value === 'global' ? '' : value)}>
                <SelectTrigger className="h-9 w-full">
                  <SelectValue placeholder="不指定（全局共享）" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="global">不指定（全局共享）</SelectItem>
                  {agents.map((a) => (
                    <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          {/* 内容 */}
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">内容（Markdown）</label>
            <div className="rounded-md border border-input overflow-hidden">
              <MonacoEditor
                value={content}
                onChange={setContent}
                language="markdown"
                height="300px"
              />
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={creating}>
            取消
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={creating || !title.trim() || !content.trim()}
            className="bg-blue-600 text-white hover:bg-blue-700"
          >
            {creating ? (
              <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
            ) : (
              <Plus className="h-3.5 w-3.5 mr-1" />
            )}
            创建
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ====================================================
// 文件上传按钮（支持 .md/.txt 文件）
// ====================================================
function UploadButton({ onUploaded, agentId }: { onUploaded: (item: KnowledgeItem) => void; agentId?: string }) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)

  const handleFile = async (file: File) => {
    if (!file) return
    // 校验文件类型
    const name = file.name.toLowerCase()
    if (!name.endsWith('.md') && !name.endsWith('.txt') && !name.endsWith('.markdown')) {
      toast.error('仅支持 .md / .txt 文件')
      return
    }
    // 校验文件大小（5MB 上限）
    if (file.size > 5 * 1024 * 1024) {
      toast.error('文件过大，请上传 5MB 以内的文件')
      return
    }
    setUploading(true)
    try {
      const text = await file.text()
      // 文件名作为标题（去除扩展名）
      const title = file.name.replace(/\.(md|txt|markdown)$/i, '')
      const res = await api<ItemResponse>('/api/knowledge', {
        method: 'POST',
        body: JSON.stringify({
          title,
          content: text,
          source: 'upload',
          sourceUrl: '',
          category: 'general',
          tags: '',
          agentId: agentId || undefined,
        }),
      })
      onUploaded(res.item)
      toast.success(`已上传：${title}`)
    } catch (e) {
      toast.error('上传失败', { description: (e as Error).message })
    } finally {
      setUploading(false)
      // 重置 input，便于重复上传同一文件
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept=".md,.txt,.markdown"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) handleFile(f)
        }}
      />
      <Button
        variant="outline"
        size="sm"
        className="h-9"
        disabled={uploading}
        onClick={() => inputRef.current?.click()}
      >
        {uploading ? (
          <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
        ) : (
          <Upload className="h-3.5 w-3.5 mr-1.5" />
        )}
        {uploading ? '上传中…' : '上传文件'}
      </Button>
    </>
  )
}
