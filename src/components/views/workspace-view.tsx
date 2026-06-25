'use client'

// ====================================================
// 工作空间视图：文件预览与编辑
// 三栏布局：
// - 左侧：智能体列表（选择哪个智能体的工作空间）
// - 中间：文件树列表（按目录分组，支持折叠/展开）
// - 右侧：文件预览/编辑区（Markdown / 图片 / 代码 / 文本）
// 支持：新建文件、保存（Ctrl+S）、删除、toast 提示
// ====================================================

import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { ScrollArea } from '@/components/ui/scroll-area'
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
  FolderOpen,
  FileText,
  FileCode,
  FileImage,
  File,
  Folder,
  FolderTree,
  ChevronRight,
  ChevronDown,
  Plus,
  Save,
  Trash2,
  Loader2,
  Bot,
  HardDrive,
  RefreshCw,
} from 'lucide-react'

// MDXEditor 相关导入（Markdown 实时预览编辑器）
import {
  MDXEditor,
  toolbarPlugin,
  headingsPlugin,
  listsPlugin,
  linkPlugin,
  quotePlugin,
  markdownShortcutPlugin,
  BoldItalicUnderlineToggles,
  ListsToggle,
  CreateLink,
  UndoRedo,
  BlockTypeSelect,
  InsertCodeBlock,
  InsertThematicBreak,
} from '@mdxeditor/editor'
import '@mdxeditor/editor/style.css'

// ----------------------------------------------------
// 类型定义
// ----------------------------------------------------

/** 智能体摘要（来自 /api/workspace） */
interface AgentItem {
  id: string
  name: string
  type: string
  description: string
  workspace: {
    agentId: string
    path: string
    exists: boolean
    files: string[]
    sizeBytes: number
  }
}

/** 文件读取响应 */
interface FileReadResponse {
  content: string
  type: 'text' | 'image'
  mime?: string
}

/** 文件树节点 */
interface FileTreeNode {
  name: string
  path: string // 相对工作区根目录的路径
  isDirectory: boolean
  children?: FileTreeNode[]
}

// ----------------------------------------------------
// 常量
// ----------------------------------------------------

// Markdown 文件扩展名
const MARKDOWN_EXTENSIONS = new Set(['.md', '.mdx', '.markdown'])
// 图片文件扩展名
const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp'])
// 代码文件扩展名
const CODE_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.json', '.py', '.go', '.rs', '.java',
  '.c', '.cpp', '.h', '.hpp', '.cs', '.rb', '.php', '.swift', '.kt',
  '.sh', '.bash', '.zsh', '.yaml', '.yml', '.toml', '.xml', '.html',
  '.css', '.scss', '.less', '.vue', '.svelte', '.sql', '.lua', '.r',
  '.dart', '.gradle', '.dockerfile', '.gitignore', '.env',
])

// 文件类型分类
type FileType = 'markdown' | 'image' | 'code' | 'text'

// ----------------------------------------------------
// 辅助函数
// ----------------------------------------------------

/** 根据文件路径获取文件类型 */
function getFileType(filePath: string): FileType {
  const ext = filePath.slice(filePath.lastIndexOf('.')).toLowerCase()
  if (MARKDOWN_EXTENSIONS.has(ext)) return 'markdown'
  if (IMAGE_EXTENSIONS.has(ext)) return 'image'
  if (CODE_EXTENSIONS.has(ext)) return 'code'
  return 'text'
}

/** 格式化文件大小 */
function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** 将文件路径数组构建为树形结构 */
function buildFileTree(files: string[]): FileTreeNode[] {
  const root: FileTreeNode = { name: '', path: '', isDirectory: true, children: [] }

  for (const filePath of files) {
    const parts = filePath.split('/')
    let current = root

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]
      const isLast = i === parts.length - 1
      const fullPath = parts.slice(0, i + 1).join('/')

      if (!current.children) current.children = []

      // 查找是否已存在同名子节点
      let child = current.children.find((c) => c.name === part)
      if (!child) {
        child = {
          name: part,
          path: fullPath,
          isDirectory: !isLast,
          children: isLast ? undefined : [],
        }
        current.children.push(child)
      }
      current = child
    }
  }

  // 排序：目录在前，文件在后；同类按名称排序
  function sortTree(node: FileTreeNode) {
    if (!node.children) return
    node.children.sort((a, b) => {
      if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1
      return a.name.localeCompare(b.name)
    })
    node.children.forEach(sortTree)
  }
  sortTree(root)

  return root.children || []
}

// ----------------------------------------------------
// 文件图标组件
// ----------------------------------------------------

function FileIcon({ filePath, className }: { filePath: string; className?: string }) {
  const type = getFileType(filePath)
  if (type === 'markdown') return <FileText className={className} />
  if (type === 'image') return <FileImage className={className} />
  if (type === 'code') return <FileCode className={className} />
  return <File className={className} />
}

// ----------------------------------------------------
// 文件树节点组件（递归渲染，支持折叠/展开）
// ----------------------------------------------------

function FileTreeItem({
  node,
  level,
  selectedPath,
  onSelect,
  expandedDirs,
  toggleDir,
}: {
  node: FileTreeNode
  level: number
  selectedPath: string | null
  onSelect: (path: string) => void
  expandedDirs: Set<string>
  toggleDir: (path: string) => void
}) {
  const indent = level * 16

  if (node.isDirectory) {
    const expanded = expandedDirs.has(node.path)
    return (
      <div>
        <button
          onClick={() => toggleDir(node.path)}
          className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-sm text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
          style={{ paddingLeft: indent + 8 }}
        >
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0" />
          )}
          {expanded ? (
            <FolderOpen className="h-3.5 w-3.5 shrink-0 text-amber-500" />
          ) : (
            <Folder className="h-3.5 w-3.5 shrink-0 text-amber-500" />
          )}
          <span className="truncate font-medium">{node.name}</span>
        </button>
        {expanded &&
          node.children?.map((child) => (
            <FileTreeItem
              key={child.path}
              node={child}
              level={level + 1}
              selectedPath={selectedPath}
              onSelect={onSelect}
              expandedDirs={expandedDirs}
              toggleDir={toggleDir}
            />
          ))}
      </div>
    )
  }

  // 文件节点
  const isSelected = selectedPath === node.path
  return (
    <button
      onClick={() => onSelect(node.path)}
      className={cn(
        'flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-sm transition-colors',
        isSelected
          ? 'bg-primary/10 text-primary font-medium'
          : 'text-muted-foreground hover:bg-accent hover:text-foreground',
      )}
      style={{ paddingLeft: indent + 8 + 20 }}
    >
      <FileIcon filePath={node.path} className="h-3.5 w-3.5 shrink-0" />
      <span className="truncate">{node.name}</span>
    </button>
  )
}

// ----------------------------------------------------
// Markdown 编辑器组件（使用 MDXEditor）
// 通过 mounted 状态确保仅在客户端渲染，避免 SSR 问题
// ----------------------------------------------------

function MarkdownEditor({
  markdown,
  onChange,
  onSave,
}: {
  markdown: string
  onChange: (s: string) => void
  onSave: () => void
}) {
  return (
    <div
      className="h-full overflow-auto"
      onKeyDown={(e) => {
        // Ctrl+S / Cmd+S 保存
        if ((e.ctrlKey || e.metaKey) && e.key === 's') {
          e.preventDefault()
          onSave()
        }
      }}
    >
      <MDXEditor
        markdown={markdown}
        onChange={(md) => onChange(md)}
        contentEditableClassName="prose prose-sm dark:prose-invert max-w-none min-h-[300px] px-4 py-3 focus:outline-none"
        className="dark:prose-invert"
        plugins={[
          toolbarPlugin({
            toolbarContents: () => (
              <div className="mdx-toolbar flex flex-wrap items-center gap-1 border-b bg-muted/30 px-2 py-1.5">
                <UndoRedo />
                <BlockTypeSelect />
                <BoldItalicUnderlineToggles />
                <ListsToggle />
                <CreateLink />
                <InsertCodeBlock />
                <InsertThematicBreak />
              </div>
            ),
          }),
          headingsPlugin(),
          listsPlugin(),
          linkPlugin(),
          quotePlugin(),
          markdownShortcutPlugin(),
        ]}
      />
    </div>
  )
}

// ====================================================
// 主视图
// ====================================================
export function WorkspaceView() {
  // ---------- 智能体列表状态 ----------
  const [agents, setAgents] = useState<AgentItem[]>([])
  const [loadingAgents, setLoadingAgents] = useState(true)
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null)

  // ---------- 文件列表状态 ----------
  const [files, setFiles] = useState<string[]>([])
  const [loadingFiles, setLoadingFiles] = useState(false)
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(new Set())

  // ---------- 当前文件状态 ----------
  const [selectedFile, setSelectedFile] = useState<string | null>(null)
  const [fileContent, setFileContent] = useState<string>('')
  const [originalContent, setOriginalContent] = useState<string>('')
  const [loadingFile, setLoadingFile] = useState(false)
  const [saving, setSaving] = useState(false)

  // ---------- 新建文件对话框 ----------
  const [newFileOpen, setNewFileOpen] = useState(false)
  const [newFilePath, setNewFilePath] = useState('')
  const [newFileContent, setNewFileContent] = useState('')

  // ---------- 删除确认 ----------
  const [deletePath, setDeletePath] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)

  // ---------- 客户端挂载标记（用于 MDXEditor 的 SSR 防护） ----------
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])

  // ----------------------------------------------------
  // 数据加载
  // ----------------------------------------------------

  // 加载智能体列表（含工作空间信息）
  const loadAgents = useCallback(async () => {
    setLoadingAgents(true)
    try {
      const res = await api<{ agents: AgentItem[] }>('/api/workspace')
      setAgents(res.agents || [])
      // 默认选中第一个智能体
      if (res.agents && res.agents.length > 0 && !selectedAgentId) {
        setSelectedAgentId(res.agents[0].id)
      }
    } catch (e) {
      toast.error('加载智能体列表失败', { description: (e as Error).message })
    } finally {
      setLoadingAgents(false)
    }
  }, [selectedAgentId])

  // 加载文件列表
  const loadFiles = useCallback(async () => {
    if (!selectedAgentId) return
    setLoadingFiles(true)
    // 切换智能体时清空当前选中文件
    setSelectedFile(null)
    setFileContent('')
    setOriginalContent('')
    try {
      const res = await api<{ files: string[] }>(`/api/workspace/${selectedAgentId}`)
      setFiles(res.files || [])
    } catch (e) {
      toast.error('加载文件列表失败', { description: (e as Error).message })
      setFiles([])
    } finally {
      setLoadingFiles(false)
    }
  }, [selectedAgentId])

  // 初始加载智能体
  useEffect(() => {
    loadAgents()
  }, [loadAgents])

  // 智能体变更时加载文件
  useEffect(() => {
    loadFiles()
  }, [loadFiles])

  // ----------------------------------------------------
  // 文件操作
  // ----------------------------------------------------

  // 选中文件时加载内容
  const handleSelectFile = useCallback(async (filePath: string) => {
    if (!selectedAgentId) return
    // 如果当前有未保存的修改，提示
    if (selectedFile && fileContent !== originalContent) {
      if (!confirm('当前文件有未保存的修改，是否放弃？')) return
    }

    setSelectedFile(filePath)
    setLoadingFile(true)
    setFileContent('')
    setOriginalContent('')
    try {
      const res = await api<FileReadResponse>(
        `/api/workspace/${selectedAgentId}/file?path=${encodeURIComponent(filePath)}`,
      )
      if (res.type === 'image') {
        // 图片：content 为 base64
        setFileContent(res.content)
      } else {
        setFileContent(res.content)
      }
      setOriginalContent(res.content)
    } catch (e) {
      toast.error('读取文件失败', { description: (e as Error).message })
    } finally {
      setLoadingFile(false)
    }
  }, [selectedAgentId, selectedFile, fileContent, originalContent])

  // 保存文件
  const handleSave = useCallback(async () => {
    if (!selectedAgentId || !selectedFile) return
    // 图片文件不支持编辑保存
    if (getFileType(selectedFile) === 'image') {
      toast.info('图片文件不支持编辑保存')
      return
    }
    setSaving(true)
    try {
      await api(`/api/workspace/${selectedAgentId}`, {
        method: 'POST',
        body: JSON.stringify({ path: selectedFile, content: fileContent }),
      })
      setOriginalContent(fileContent)
      toast.success(`已保存「${selectedFile}」`)
    } catch (e) {
      toast.error('保存失败', { description: (e as Error).message })
    } finally {
      setSaving(false)
    }
  }, [selectedAgentId, selectedFile, fileContent])

  // 新建文件
  const handleCreateFile = useCallback(async () => {
    if (!selectedAgentId) return
    const trimmedPath = newFilePath.trim()
    if (!trimmedPath) {
      toast.error('请输入文件路径')
      return
    }
    setSaving(true)
    try {
      await api(`/api/workspace/${selectedAgentId}`, {
        method: 'POST',
        body: JSON.stringify({ path: trimmedPath, content: newFileContent }),
      })
      toast.success(`已创建「${trimmedPath}」`)
      setNewFileOpen(false)
      setNewFilePath('')
      setNewFileContent('')
      // 刷新文件列表
      await loadFiles()
      // 自动选中新文件
      setSelectedFile(trimmedPath)
      setFileContent(newFileContent)
      setOriginalContent(newFileContent)
    } catch (e) {
      toast.error('创建文件失败', { description: (e as Error).message })
    } finally {
      setSaving(false)
    }
  }, [selectedAgentId, newFilePath, newFileContent, loadFiles])

  // 删除文件
  const handleDeleteFile = useCallback(async () => {
    if (!selectedAgentId || !deletePath) return
    setDeleting(true)
    try {
      await api(
        `/api/workspace/${selectedAgentId}/file?path=${encodeURIComponent(deletePath)}`,
        { method: 'DELETE' },
      )
      toast.success(`已删除「${deletePath}」`)
      // 如果删除的是当前选中文件，清空编辑区
      if (selectedFile === deletePath) {
        setSelectedFile(null)
        setFileContent('')
        setOriginalContent('')
      }
      setDeletePath(null)
      // 刷新文件列表
      await loadFiles()
    } catch (e) {
      toast.error('删除失败', { description: (e as Error).message })
    } finally {
      setDeleting(false)
    }
  }, [selectedAgentId, deletePath, selectedFile, loadFiles])

  // ----------------------------------------------------
  // 目录折叠/展开
  // ----------------------------------------------------

  const toggleDir = useCallback((dirPath: string) => {
    setExpandedDirs((prev) => {
      const next = new Set(prev)
      if (next.has(dirPath)) {
        next.delete(dirPath)
      } else {
        next.add(dirPath)
      }
      return next
    })
  }, [])

  // ----------------------------------------------------
  // 计算属性
  // ----------------------------------------------------

  // 文件树
  const fileTree = useMemo(() => buildFileTree(files), [files])

  // 当前选中智能体
  const selectedAgent = useMemo(
    () => agents.find((a) => a.id === selectedAgentId),
    [agents, selectedAgentId],
  )

  // 当前文件类型
  const currentFileType = selectedFile ? getFileType(selectedFile) : null

  // 内容是否已修改（dirty 状态）
  const isDirty = selectedFile !== null && fileContent !== originalContent

  // ----------------------------------------------------
  // 渲染
  // ----------------------------------------------------

  return (
    <div className="space-y-4">
      {/* 标题区 */}
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-amber-500 to-orange-600 text-white shadow-sm">
            <FolderOpen className="h-4 w-4" />
          </div>
          <h2 className="text-2xl font-bold tracking-tight">工作空间</h2>
          <Badge variant="outline" className="font-mono text-[10px]">文件预览编辑</Badge>
        </div>
        <p className="text-sm text-muted-foreground">
          预览与编辑智能体工作空间中的文件，支持 Markdown 实时预览、图片查看与代码编辑
        </p>
      </div>

      {/* 三栏布局 */}
      <div className="grid grid-cols-1 lg:grid-cols-[220px_280px_1fr] gap-4 h-[calc(100vh-220px)] min-h-[500px]">
        {/* ============ 左侧：智能体列表 ============ */}
        <div className="flex flex-col rounded-xl border bg-card overflow-hidden">
          <div className="flex items-center justify-between px-3 py-2.5 border-b bg-muted/30">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
              <Bot className="h-3.5 w-3.5" /> 智能体
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="h-6 w-6 p-0"
              onClick={loadAgents}
              title="刷新"
            >
              <RefreshCw className="h-3 w-3" />
            </Button>
          </div>
          <ScrollArea className="flex-1">
            <div className="p-1.5 space-y-0.5">
              {loadingAgents ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <Skeleton key={i} className="h-9 w-full rounded-md" />
                ))
              ) : agents.length === 0 ? (
                <div className="px-2 py-8 text-center text-xs text-muted-foreground">
                  暂无智能体
                </div>
              ) : (
                agents.map((agent) => {
                  const active = agent.id === selectedAgentId
                  return (
                    <button
                      key={agent.id}
                      onClick={() => setSelectedAgentId(agent.id)}
                      className={cn(
                        'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors text-left',
                        active
                          ? 'bg-primary/10 text-primary font-medium'
                          : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                      )}
                    >
                      <div className={cn(
                        'flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[10px] font-bold',
                        active
                          ? 'bg-primary/20 text-primary'
                          : 'bg-muted text-muted-foreground',
                      )}>
                        {agent.name.charAt(0).toUpperCase()}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="truncate">{agent.name}</div>
                        <div className="text-[10px] text-muted-foreground truncate">
                          {agent.workspace.files.length} 个文件
                        </div>
                      </div>
                    </button>
                  )
                })
              )}
            </div>
          </ScrollArea>
        </div>

        {/* ============ 中间：文件树 ============ */}
        <div className="flex flex-col rounded-xl border bg-card overflow-hidden">
          <div className="flex items-center justify-between px-3 py-2.5 border-b bg-muted/30">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
              <FolderTree className="h-3.5 w-3.5" /> 文件列表
            </div>
            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="sm"
                className="h-6 w-6 p-0"
                onClick={loadFiles}
                title="刷新"
                disabled={!selectedAgentId || loadingFiles}
              >
                <RefreshCw className={cn('h-3 w-3', loadingFiles && 'animate-spin')} />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="h-6 w-6 p-0"
                onClick={() => {
                  setNewFilePath('')
                  setNewFileContent('')
                  setNewFileOpen(true)
                }}
                title="新建文件"
                disabled={!selectedAgentId}
              >
                <Plus className="h-3 w-3" />
              </Button>
            </div>
          </div>
          <ScrollArea className="flex-1">
            <div className="p-1.5">
              {loadingFiles ? (
                <div className="space-y-1">
                  {Array.from({ length: 6 }).map((_, i) => (
                    <Skeleton key={i} className="h-7 w-full rounded-md" />
                  ))}
                </div>
              ) : !selectedAgentId ? (
                <div className="px-2 py-8 text-center text-xs text-muted-foreground">
                  请先选择智能体
                </div>
              ) : files.length === 0 ? (
                <div className="px-2 py-8 text-center text-xs text-muted-foreground">
                  工作空间为空
                  <br />
                  <span className="text-[10px]">点击 + 新建文件</span>
                </div>
              ) : (
                fileTree.map((node) => (
                  <FileTreeItem
                    key={node.path}
                    node={node}
                    level={0}
                    selectedPath={selectedFile}
                    onSelect={handleSelectFile}
                    expandedDirs={expandedDirs}
                    toggleDir={toggleDir}
                  />
                ))
              )}
            </div>
          </ScrollArea>
          {/* 工作空间信息 */}
          {selectedAgent && (
            <div className="px-3 py-2 border-t bg-muted/20 text-[10px] text-muted-foreground flex items-center gap-1.5">
              <HardDrive className="h-3 w-3" />
              {formatSize(selectedAgent.workspace.sizeBytes)}
              <span className="ml-auto">{files.length} 个文件</span>
            </div>
          )}
        </div>

        {/* ============ 右侧：文件预览/编辑区 ============ */}
        <div className="flex flex-col rounded-xl border bg-card overflow-hidden">
          {/* 顶部工具栏 */}
          <div className="flex items-center justify-between px-3 py-2 border-b bg-muted/30 gap-2">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              {selectedFile ? (
                <>
                  <FileIcon filePath={selectedFile} className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <span className="text-sm font-medium truncate" title={selectedFile}>
                    {selectedFile}
                  </span>
                  {isDirty && (
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-500 shrink-0" title="未保存" />
                  )}
                </>
              ) : (
                <span className="text-xs text-muted-foreground">未选中文件</span>
              )}
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                onClick={handleSave}
                disabled={!selectedFile || saving || !isDirty || currentFileType === 'image'}
                title="保存 (Ctrl+S)"
              >
                {saving ? (
                  <Loader2 className="h-3 w-3 mr-1 animate-spin" />
                ) : (
                  <Save className="h-3 w-3 mr-1" />
                )}
                保存
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 w-7 p-0 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                onClick={() => setDeletePath(selectedFile)}
                disabled={!selectedFile || deleting}
                title="删除"
              >
                <Trash2 className="h-3 w-3" />
              </Button>
            </div>
          </div>

          {/* 内容区 */}
          <div className="flex-1 overflow-hidden">
            {!selectedFile ? (
              <div className="flex h-full items-center justify-center text-center p-8">
                <div className="space-y-2">
                  <div className="flex h-16 w-16 mx-auto items-center justify-center rounded-2xl bg-gradient-to-br from-amber-500/10 to-orange-600/10 text-amber-600 dark:text-amber-400">
                    <FileText className="h-8 w-8" />
                  </div>
                  <p className="text-sm font-medium text-foreground">选择文件以预览或编辑</p>
                  <p className="text-xs text-muted-foreground">
                    从左侧文件列表中选择一个文件
                  </p>
                </div>
              </div>
            ) : loadingFile ? (
              <div className="p-4 space-y-2">
                <Skeleton className="h-4 w-1/3" />
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-4 w-1/2" />
                <Skeleton className="h-32 w-full" />
              </div>
            ) : currentFileType === 'image' ? (
              // 图片预览
              <ScrollArea className="h-full">
                <div className="flex items-center justify-center p-4 min-h-full">
                  <img
                    src={`data:image/${selectedFile.split('.').pop()};base64,${fileContent}`}
                    alt={selectedFile}
                    className="max-w-full max-h-full object-contain rounded-lg shadow-sm"
                  />
                </div>
              </ScrollArea>
            ) : currentFileType === 'markdown' ? (
              // Markdown 编辑器（MDXEditor）
              mounted ? (
                <MarkdownEditor
                  key={selectedFile}
                  markdown={fileContent}
                  onChange={setFileContent}
                  onSave={handleSave}
                />
              ) : (
                <div className="p-4 space-y-2">
                  <Skeleton className="h-8 w-full" />
                  <Skeleton className="h-4 w-2/3" />
                  <Skeleton className="h-4 w-1/2" />
                  <Skeleton className="h-32 w-full" />
                </div>
              )
            ) : (
              // 代码 / 文本编辑器（textarea）
              <Textarea
                key={selectedFile}
                value={fileContent}
                onChange={(e) => setFileContent(e.target.value)}
                onKeyDown={(e) => {
                  // Ctrl+S / Cmd+S 保存
                  if ((e.ctrlKey || e.metaKey) && e.key === 's') {
                    e.preventDefault()
                    handleSave()
                  }
                }}
                className="h-full w-full rounded-none border-0 resize-none font-mono text-sm leading-relaxed focus-visible:ring-0"
                placeholder="文件内容为空"
                spellCheck={false}
              />
            )}
          </div>
        </div>
      </div>

      {/* ============ 新建文件对话框 ============ */}
      <Dialog open={newFileOpen} onOpenChange={(open) => !saving && setNewFileOpen(open)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-1.5">
              <Plus className="h-4 w-4 text-emerald-500" /> 新建文件
            </DialogTitle>
            <DialogDescription>
              在当前智能体工作空间中创建新文件，路径支持子目录（如 output/notes.md）
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label className="text-xs">文件路径</Label>
              <Input
                value={newFilePath}
                onChange={(e) => setNewFilePath(e.target.value)}
                placeholder="如：output/notes.md"
                className="h-8 text-sm font-mono"
                autoFocus
              />
              <p className="text-[10px] text-muted-foreground">
                相对于工作区根目录，自动创建父目录
              </p>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">文件内容（可选）</Label>
              <Textarea
                value={newFileContent}
                onChange={(e) => setNewFileContent(e.target.value)}
                placeholder="输入文件初始内容..."
                className="min-h-[120px] text-sm font-mono"
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setNewFileOpen(false)}
              disabled={saving}
            >
              取消
            </Button>
            <Button
              size="sm"
              onClick={handleCreateFile}
              disabled={saving || !newFilePath.trim()}
              className="bg-gradient-to-br from-emerald-500 to-teal-600 text-white"
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
              ) : (
                <Plus className="h-3.5 w-3.5 mr-1" />
              )}
              创建
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ============ 删除确认对话框 ============ */}
      <AlertDialog
        open={!!deletePath}
        onOpenChange={(open) => !deleting && setDeletePath(open ? deletePath : null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认删除文件？</AlertDialogTitle>
            <AlertDialogDescription>
              即将删除「{deletePath}」，此操作不可撤销，删除后文件无法恢复。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteFile}
              disabled={deleting}
              className="bg-rose-600 hover:bg-rose-700 text-white"
            >
              {deleting ? (
                <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
              ) : null}
              确认删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
