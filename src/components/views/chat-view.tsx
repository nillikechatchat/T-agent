'use client'

// 智能体对话视图：左侧会话列表 + 右侧聊天主区

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useAppStore } from '@/lib/store'
import { getAgentTypeInfo, type AgentType } from '@/lib/agents'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Textarea } from '@/components/ui/textarea'
import { Skeleton } from '@/components/ui/skeleton'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { MessageContent } from '@/components/chat/message-content'
import {
  EmptyState,
  ErrorState,
  LoadingState,
  SectionSkeleton,
} from '@/components/ui/feedback'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { useIsMobile } from '@/hooks/use-mobile'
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Plus,
  MessageSquare,
  Send,
  Trash2,
  Bot,
  Sparkles,
  Search,
  Code2,
  BarChart3,
  Network,
  Crown,
  Eraser,
  ArrowRight,
  Clock,
  Hash,
  Paperclip,
  Globe,
  FileText,
  X,
  CheckSquare,
  Users,
  Loader2,
  Settings,
  MoreVertical,
  AlertTriangle,
  PanelLeft,
} from 'lucide-react'

// ---------- 类型定义 ----------
interface Agent {
  id: string
  name: string
  description: string
  type: string
  systemPrompt: string
  temperature: number
  status: string
}

interface Conversation {
  id: string
  title: string
  agentId: string
  createdAt: string
  updatedAt: string
  agent?: Agent
  _count?: { messages: number }
}

interface Message {
  id: string
  role: string
  content: string
  thinking?: string
  tokens?: number
  createdAt: string
  isStreaming?: boolean
}

// ---------- 群聊类型 ----------
interface GroupAgent {
  id: string
  name: string
  type: string
  avatar: string | null
  status: string
}

interface GroupConversation {
  id: string
  title: string
  description: string
  agentIds: string[]
  agents: GroupAgent[]
  createdBy: string
  matrixRoomId: string
  messageCount: number
  createdAt: string
  updatedAt: string
  lastMessage: {
    id: string
    role: string
    content: string
    agentId: string
    agentName: string
    createdAt: string
  } | null
}

interface GroupMessage {
  id: string
  groupConversationId: string
  role: string
  content: string
  thinking?: string
  agentId: string
  agentName: string
  tokens: number
  createdAt: string
  status?: 'success' | 'failed'
  error?: string
  isStreaming?: boolean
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

// ---------- 建议提示词 ----------
const SUGGESTIONS: Record<AgentType, string[]> = {
  assistant: ['帮我规划今天的工作清单', '用通俗的话解释一下量子计算', '写一段简洁的自我介绍'],
  researcher: ['近一年 LLM Agent 有哪些关键进展？', '对比 ReAct 与 Tree-of-Thought', '推荐 5 篇多智能体协作论文'],
  coder: ['用 TypeScript 写一个防抖函数', '解释 React useEffect 闭包陷阱', '帮我重构这段回调地狱代码'],
  analyst: ['分析近 14 天运行趋势', '哪些智能体成功率最低？', '给出本周任务完成率洞察'],
  creative: ['为一款智能体平台写 slogan', '构思 3 个产品宣传文案', '设计一个 hero banner 概念'],
  coordinator: ['拆解"上线一个新功能"为子任务', '协调多个智能体完成周报', '规划下一次产品发布流程'],
  supervisor: ['帮我规划一个完整的智能体项目，并记住我的偏好', '协调多个智能体帮我调研并总结多智能体系统', '追踪我的任务进度，主动提醒未完成项'],
}

// ---------- 时间格式化 ----------
function formatTime(iso: string): string {
  const d = new Date(iso)
  const now = new Date()
  const diff = now.getTime() - d.getTime()
  const day = 24 * 60 * 60 * 1000
  if (diff < 60 * 1000) return '刚刚'
  if (diff < 60 * 60 * 1000) return `${Math.floor(diff / 60000)} 分钟前`
  if (diff < day) return `${Math.floor(diff / 3600000)} 小时前`
  if (diff < 7 * day) return `${Math.floor(diff / day)} 天前`
  return `${d.getMonth() + 1}/${d.getDate()}`
}

// ====================================================
// 主视图
// ====================================================
export function ChatView() {
  const {
    selectedAgentId,
    setSelectedAgentId,
    selectedConversationId,
    setSelectedConversationId,
  } = useAppStore()

  const [agents, setAgents] = useState<Agent[]>([])
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [currentConv, setCurrentConv] = useState<Conversation | null>(null)
  const [messages, setMessages] = useState<Message[]>([])

  const [loadingAgents, setLoadingAgents] = useState(true)
  const [loadingConvs, setLoadingConvs] = useState(false)
  const [loadingMsgs, setLoadingMsgs] = useState(false)
  const [sending, setSending] = useState(false)
  // 消息加载错误（用于 ErrorState 渲染）
  const [loadError, setLoadError] = useState<string | null>(null)
  const [loadGroupError, setLoadGroupError] = useState<string | null>(null)

  // 移动端侧边栏抽屉
  const isMobile = useIsMobile()
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false)

  const [input, setInput] = useState('')
  const [deleteConvId, setDeleteConvId] = useState<string | null>(null)
  const [mentionable, setMentionable] = useState<{ workflows: Array<{ id: string; name: string; description: string; nodeCount: number; type: 'workflow' }>; agents: Array<{ id: string; name: string; type: string; description: string; kind: 'agent' }> }>({ workflows: [], agents: [] })
  const [mentionQuery, setMentionQuery] = useState<string | null>(null)
  const [mentionIndex, setMentionIndex] = useState(0)
  const [deleting, setDeleting] = useState(false)

  // 文件上传 + 联网检索 + 快捷指令
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [uploadedFile, setUploadedFile] = useState<{ name: string; size: number; content: string } | null>(null)
  const [webSearchEnabled, setWebSearchEnabled] = useState(false)

  // 群聊模式（持久化）
  const [groupMode, setGroupMode] = useState(false)
  const [groupConversations, setGroupConversations] = useState<GroupConversation[]>([])
  const [selectedGroupConvId, setSelectedGroupConvId] = useState<string | null>(null)
  const [currentGroupConv, setCurrentGroupConv] = useState<GroupConversation | null>(null)
  const [groupMessages, setGroupMessages] = useState<GroupMessage[]>([])
  const [loadingGroupConvs, setLoadingGroupConvs] = useState(false)
  const [loadingGroupMsgs, setLoadingGroupMsgs] = useState(false)

  // 群聊 Dialog 状态
  const [showCreateGroup, setShowCreateGroup] = useState(false)
  const [showManageGroup, setShowManageGroup] = useState(false)
  const [deleteGroupConvId, setDeleteGroupConvId] = useState<string | null>(null)
  const [managingConvId, setManagingConvId] = useState<string | null>(null)
  const [createGroupTitle, setCreateGroupTitle] = useState('')
  const [createGroupDesc, setCreateGroupDesc] = useState('')
  const [createGroupAgentIds, setCreateGroupAgentIds] = useState<Set<string>>(new Set())
  const [creatingGroup, setCreatingGroup] = useState(false)

  // 管理群聊表单
  const [manageGroupTitle, setManageGroupTitle] = useState('')
  const [manageGroupDesc, setManageGroupDesc] = useState('')
  const [manageGroupAgentIds, setManageGroupAgentIds] = useState<Set<string>>(new Set())
  const [updatingGroup, setUpdatingGroup] = useState(false)
  const [deletingGroup, setDeletingGroup] = useState(false)

  const messagesEndRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  // 当前选中的智能体（store 优先，否则取第一个）
  const currentAgent = useMemo(() => {
    if (selectedAgentId) {
      return agents.find((a) => a.id === selectedAgentId) ?? null
    }
    return agents[0] ?? null
  }, [agents, selectedAgentId])

  // 加载智能体列表
  useEffect(() => {
    setLoadingAgents(true)
    api<{ agents: Agent[] }>('/api/agents')
      .then((res) => setAgents(res.agents))
      .catch((e) => toast.error('加载智能体失败', { description: (e as Error).message }))
      .finally(() => setLoadingAgents(false))
    // 加载可 @ 提及的工作流+智能体
    api<{ workflows: Array<{ id: string; name: string; description: string; nodeCount: number; type: 'workflow' }>; agents: Array<{ id: string; name: string; type: string; description: string; kind: 'agent' }> }>('/api/conversations/mentionable')
      .then(setMentionable)
      .catch(() => {})
  }, [])

  // 智能体变化时，加载该智能体的会话列表
  const loadConversations = useCallback(async (agentId: string) => {
    setLoadingConvs(true)
    try {
      const res = await api<{ conversations: Conversation[] }>(
        `/api/conversations?agentId=${encodeURIComponent(agentId)}`
      )
      setConversations(res.conversations)
    } catch (e) {
      toast.error('加载会话失败', { description: (e as Error).message })
    } finally {
      setLoadingConvs(false)
    }
  }, [])

  useEffect(() => {
    if (currentAgent) {
      loadConversations(currentAgent.id)
    } else {
      setConversations([])
    }
    // 切换智能体时清空当前会话
    setSelectedConversationId(null)
    setCurrentConv(null)
    setMessages([])
  }, [currentAgent?.id])

  // 加载会话详情
  const loadConversation = useCallback(async (convId: string) => {
    setLoadingMsgs(true)
    setLoadError(null)
    try {
      const res = await api<{ conversation: Conversation & { messages: Message[] } }>(
        `/api/conversations/${convId}`
      )
      setCurrentConv(res.conversation)
      setMessages(res.conversation.messages ?? [])
    } catch (e) {
      const msg = (e as Error).message
      setLoadError(msg)
      toast.error('加载会话失败', { description: msg })
    } finally {
      setLoadingMsgs(false)
    }
  }, [])

  // 选中会话变化
  useEffect(() => {
    if (selectedConversationId) {
      loadConversation(selectedConversationId)
    } else {
      setCurrentConv(null)
      setMessages([])
    }
  }, [selectedConversationId, loadConversation])

  // 自动滚动到底部
  useEffect(() => {
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' })
    }
  }, [messages, groupMessages, sending])

  // 新建会话
  const handleNewConversation = async () => {
    if (!currentAgent) return
    try {
      const res = await api<{ conversation: Conversation }>('/api/conversations', {
        method: 'POST',
        body: JSON.stringify({ agentId: currentAgent.id }),
      })
      setConversations((prev) => [res.conversation, ...prev])
      setSelectedConversationId(res.conversation.id)
      toast.success('已新建会话')
    } catch (e) {
      toast.error('新建会话失败', { description: (e as Error).message })
    }
  }

  // 切换智能体
  const handleAgentChange = (agentId: string) => {
    setSelectedAgentId(agentId)
  }

  // 发送消息
  const handleSend = async (overrideContent?: string) => {
    let content = (overrideContent ?? input).trim()
    if (!content || !currentConv || sending) return

    // 追加上传文件内容
    if (uploadedFile) {
      content = `${content}\n\n📎 附件：${uploadedFile.name}\n${uploadedFile.content ? `\n文件内容：\n${uploadedFile.content.slice(0, 10000)}` : ''}`
      setUploadedFile(null)
    }

    // 联网检索：在内容前插入搜索指令
    if (webSearchEnabled) {
      content = `[联网检索已开启，请基于最新信息回复]\n${content}`
    }

    // 乐观更新：先追加用户消息
    const optimisticUser: Message = {
      id: `tmp-user-${Date.now()}`,
      role: 'user',
      content,
      createdAt: new Date().toISOString(),
    }
    // 流式助手消息占位
    const optimisticAssistant: Message = {
      id: `tmp-assistant-${Date.now()}`,
      role: 'assistant',
      content: '',
      thinking: '',
      createdAt: new Date().toISOString(),
      isStreaming: true,
    }
    setMessages((prev) => [...prev, optimisticUser, optimisticAssistant])
    setInput('')
    setSending(true)

    try {
      // 使用流式接口（SSE）
      const res = await fetch(`/api/conversations/${currentConv.id}/messages/stream`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ content }),
      })

      if (!res.ok) throw new Error(`HTTP ${res.status}`)

      const reader = res.body!.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      const assistantId = optimisticAssistant.id

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const events = buffer.split('\n\n')
        buffer = events.pop() || ''
        for (const evt of events) {
          const line = evt.trim()
          if (!line.startsWith('data:')) continue
          const data = line.slice(5).trim()
          try {
            const json = JSON.parse(data)
            if (json.type === 'thinking') {
              // 追加思考内容
              setMessages((prev) => prev.map((m) =>
                m.id === assistantId ? { ...m, thinking: (m.thinking || '') + json.content } : m
              ))
            } else if (json.type === 'token') {
              // 追加回复内容
              setMessages((prev) => prev.map((m) =>
                m.id === assistantId ? { ...m, content: m.content + json.content } : m
              ))
            } else if (json.type === 'done') {
              // 完成：标记为非流式，更新 id
              setMessages((prev) => prev.map((m) =>
                m.id === assistantId ? { ...m, isStreaming: false, tokens: json.tokens } : m
              ))
            } else if (json.type === 'error') {
              setMessages((prev) => prev.map((m) =>
                m.id === assistantId ? { ...m, content: `抱歉，出错了：${json.message}`, isStreaming: false } : m
              ))
              toast.error('回复失败', { description: json.message })
            }
          } catch {}
        }
      }

      // 刷新会话列表
      if (currentAgent) {
        loadConversations(currentAgent.id)
      }
    } catch (e) {
      // 移除乐观消息
      setMessages((prev) => prev.filter((m) => m.id !== optimisticUser.id && m.id !== optimisticAssistant.id))
      toast.error('发送失败', { description: (e as Error).message })
    } finally {
      setSending(false)
    }
  }

  // 计算 @ 提及候选列表
  // 单聊模式：工作流 + 全部智能体
  // 群聊模式：仅当前群聊中的智能体（支持智能体之间 @ 对话）
  const mentionCandidates = useMemo(() => {
    if (!mentionQuery) return []
    const q = mentionQuery.toLowerCase()
    // 群聊模式：只显示当前群聊的智能体
    if (groupMode && currentGroupConv) {
      return currentGroupConv.agents
        .filter((a) => a.name.toLowerCase().includes(q))
        .slice(0, 8)
        .map((a) => ({
          id: a.id,
          name: a.name,
          description: `${a.type} · 群聊成员`,
          nodeCount: 0,
          kind: 'agent' as const,
        }))
    }
    // 单聊模式：工作流 + 全部智能体
    const wfs = mentionable.workflows
      .filter((w) => w.name.toLowerCase().includes(q))
      .slice(0, 4)
      .map((w) => ({ ...w, kind: 'workflow' as const }))
    const ags = mentionable.agents
      .filter((a) => a.name.toLowerCase().includes(q))
      .slice(0, 3)
      .map((a) => ({ ...a, kind: 'agent' as const }))
    return [...wfs, ...ags]
  }, [mentionQuery, mentionable, groupMode, currentGroupConv])

  // 处理输入变化，检测 @ 提及
  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value
    setInput(val)
    // 检测光标位置的 @ 引用
    const cursorPos = e.target.selectionStart
    const beforeCursor = val.slice(0, cursorPos)
    const atMatch = beforeCursor.match(/@([^\s@]*)$/)
    if (atMatch) {
      setMentionQuery(atMatch[1])
      setMentionIndex(0)
    } else {
      setMentionQuery(null)
    }
  }

  // 插入提及
  const insertMention = (name: string) => {
    const ta = textareaRef.current
    if (!ta) return
    const cursorPos = ta.selectionStart
    const before = input.slice(0, cursorPos)
    const after = input.slice(cursorPos)
    const newBefore = before.replace(/@([^\s@]*)$/, `@${name} `)
    const newVal = newBefore + after
    setInput(newVal)
    setMentionQuery(null)
    // 恢复焦点
    setTimeout(() => {
      ta.focus()
      const newPos = newBefore.length
      ta.setSelectionRange(newPos, newPos)
    }, 0)
  }

  // 键盘事件
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // @ 提及导航
    if (mentionQuery && mentionCandidates.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setMentionIndex((i) => (i + 1) % mentionCandidates.length)
        return
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        setMentionIndex((i) => (i - 1 + mentionCandidates.length) % mentionCandidates.length)
        return
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault()
        const selected = mentionCandidates[mentionIndex]
        if (selected) insertMention(selected.name)
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        setMentionQuery(null)
        return
      }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      // 群聊模式调用 handleGroupSend，单聊模式调用 handleSend
      if (groupMode) {
        handleGroupSend()
      } else {
        handleSend()
      }
    }
  }

  // 删除会话
  const handleConfirmDelete = async () => {
    if (!deleteConvId) return
    setDeleting(true)
    try {
      await api(`/api/conversations/${deleteConvId}`, { method: 'DELETE' })
      setConversations((prev) => prev.filter((c) => c.id !== deleteConvId))
      if (selectedConversationId === deleteConvId) {
        setSelectedConversationId(null)
      }
      toast.success('会话已删除')
      setDeleteConvId(null)
    } catch (e) {
      toast.error('删除失败', { description: (e as Error).message })
    } finally {
      setDeleting(false)
    }
  }

  // 清空当前对话输入
  const handleClearInput = () => setInput('')

  // 文件上传
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      const formData = new FormData()
      formData.append('file', file)
      const res = await fetch('/api/chat/upload', { method: 'POST', body: formData })
      const data = await res.json()
      if (data.ok) {
        setUploadedFile({
          name: data.file.name,
          size: data.file.size,
          content: data.textContent || '',
        })
        toast.success(data.message)
      } else {
        toast.error(data.error || '上传失败')
      }
    } catch (err) {
      toast.error('上传失败', { description: (err as Error).message })
    }
    // 重置 input 以便重复上传同一文件
    e.target.value = ''
  }

  // 快捷指令
  const handleQuickCommand = async (cmd: string) => {
    const text = input.trim()
    // /建任务 直接创建任务
    if (cmd === 'task') {
      if (!text) { toast.info('请先输入任务标题'); return }
      await handleCreateTask()
      return
    }
    if (!text && cmd !== 'summarize') {
      toast.info('请先输入内容再使用快捷指令')
      return
    }
    try {
      const res = await api<{ systemPrompt: string; label: string; searchResults?: number; triggerDream?: boolean; agentId?: string }>('/api/chat/tools', {
        method: 'POST',
        body: JSON.stringify({
          action: 'execute_command',
          params: { command: cmd, text, agentId: currentAgent?.id },
        }),
      })
      // 将指令的 systemPrompt 追加到输入
      if (res.systemPrompt) {
        const combined = `[快捷指令: ${res.label}]\n${res.systemPrompt}\n\n请基于以上信息回复。`
        handleSend(combined)
      }
      if (res.searchResults !== undefined) {
        toast.success(`联网检索完成，获取 ${res.searchResults} 条结果`)
      }
      setInput('')
    } catch (e) {
      toast.error('指令执行失败', { description: (e as Error).message })
    }
  }

  // 加载群聊会话列表
  const loadGroupConversations = useCallback(async () => {
    setLoadingGroupConvs(true)
    try {
      const res = await api<{ conversations: GroupConversation[] }>('/api/group-chat')
      setGroupConversations(res.conversations)
    } catch (e) {
      toast.error('加载群聊列表失败', { description: (e as Error).message })
    } finally {
      setLoadingGroupConvs(false)
    }
  }, [])

  // 加载群聊详情（含消息历史）
  const loadGroupConversation = useCallback(async (id: string) => {
    setLoadingGroupMsgs(true)
    setLoadGroupError(null)
    try {
      const res = await api<{ conversation: GroupConversation; messages: GroupMessage[] }>(
        `/api/group-chat/${id}`
      )
      setCurrentGroupConv(res.conversation)
      setGroupMessages(res.messages)
    } catch (e) {
      const msg = (e as Error).message
      setLoadGroupError(msg)
      toast.error('加载群聊详情失败', { description: msg })
    } finally {
      setLoadingGroupMsgs(false)
    }
  }, [])

  // 切换群聊模式时加载/清空
  useEffect(() => {
    if (groupMode) {
      loadGroupConversations()
    } else {
      setSelectedGroupConvId(null)
      setCurrentGroupConv(null)
      setGroupMessages([])
    }
  }, [groupMode, loadGroupConversations])

  // 选中群聊变化时加载详情
  useEffect(() => {
    if (groupMode && selectedGroupConvId) {
      loadGroupConversation(selectedGroupConvId)
    } else {
      setCurrentGroupConv(null)
      setGroupMessages([])
    }
  }, [groupMode, selectedGroupConvId, loadGroupConversation])

  // 查找 agent 类型（用于群聊消息头像着色）
  const getAgentTypeById = useCallback(
    (agentId: string): string => {
      if (!agentId) return 'assistant'
      const a = currentGroupConv?.agents.find((x) => x.id === agentId)
      return a?.type ?? 'assistant'
    },
    [currentGroupConv]
  )

  // 新建群聊
  const handleCreateGroup = async () => {
    if (createGroupAgentIds.size < 2) {
      toast.error('请至少选择 2 个智能体')
      return
    }
    setCreatingGroup(true)
    try {
      const res = await api<{ conversation: GroupConversation }>('/api/group-chat', {
        method: 'POST',
        body: JSON.stringify({
          title: createGroupTitle.trim() || undefined,
          description: createGroupDesc.trim() || undefined,
          agentIds: Array.from(createGroupAgentIds),
        }),
      })
      setGroupConversations((prev) => [res.conversation, ...prev])
      setSelectedGroupConvId(res.conversation.id)
      setShowCreateGroup(false)
      setCreateGroupTitle('')
      setCreateGroupDesc('')
      setCreateGroupAgentIds(new Set())
      toast.success('群聊已创建')
    } catch (e) {
      toast.error('创建群聊失败', { description: (e as Error).message })
    } finally {
      setCreatingGroup(false)
    }
  }

  // 群聊发送消息（持久化版本）
  const handleGroupSend = async (overrideContent?: string) => {
    const content = (overrideContent ?? input).trim()
    if (!content || !selectedGroupConvId || sending) return

    // 乐观更新：追加用户消息
    const optimisticUser: GroupMessage = {
      id: `tmp-g-user-${Date.now()}`,
      groupConversationId: selectedGroupConvId,
      role: 'user',
      content,
      agentId: '',
      agentName: '',
      tokens: Math.ceil(content.length / 3),
      createdAt: new Date().toISOString(),
    }
    setGroupMessages((prev) => [...prev, optimisticUser])
    setInput('')
    setSending(true)

    try {
      const res = await api<{
        messages: GroupMessage[]
        totalAgents: number
        successAgents: number
      }>(`/api/group-chat/${selectedGroupConvId}/messages`, {
        method: 'POST',
        body: JSON.stringify({ content }),
      })
      // 替换乐观消息为真实消息序列（用户消息 + 各 agent 回复）
      setGroupMessages((prev) => [
        ...prev.filter((m) => m.id !== optimisticUser.id),
        ...res.messages,
      ])
      // 刷新会话列表（最新消息预览 / 时间会变化）
      loadGroupConversations()
      if (currentGroupConv) {
        setCurrentGroupConv({ ...currentGroupConv, updatedAt: new Date().toISOString() })
      }
      if (res.successAgents < res.totalAgents) {
        toast.warning(`部分智能体回复失败（${res.successAgents}/${res.totalAgents}）`)
      }
    } catch (e) {
      setGroupMessages((prev) => prev.filter((m) => m.id !== optimisticUser.id))
      toast.error('群聊发送失败', { description: (e as Error).message })
    } finally {
      setSending(false)
    }
  }

  // 打开管理群聊 Dialog（可从列表卡片或右侧 header 触发）
  const handleOpenManageGroup = (conv: GroupConversation) => {
    setManageGroupTitle(conv.title)
    setManageGroupDesc(conv.description)
    setManageGroupAgentIds(new Set(conv.agentIds))
    setManagingConvId(conv.id)
    setShowManageGroup(true)
  }

  // 更新群聊（标题 / 描述 / 成员）
  const handleUpdateGroup = async () => {
    if (!managingConvId) return
    if (manageGroupTitle.trim().length === 0) {
      toast.error('群聊标题不能为空')
      return
    }
    if (manageGroupAgentIds.size < 2) {
      toast.error('请至少选择 2 个智能体')
      return
    }
    setUpdatingGroup(true)
    try {
      const res = await api<{ conversation: GroupConversation }>(
        `/api/group-chat/${managingConvId}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            title: manageGroupTitle.trim(),
            description: manageGroupDesc,
            agentIds: Array.from(manageGroupAgentIds),
          }),
        }
      )
      // 同步更新本地状态
      setCurrentGroupConv((prev) =>
        prev && prev.id === res.conversation.id ? res.conversation : prev
      )
      setGroupConversations((prev) =>
        prev.map((c) =>
          c.id === res.conversation.id
            ? {
                ...c,
                title: res.conversation.title,
                description: res.conversation.description,
                agentIds: res.conversation.agentIds,
                agents: res.conversation.agents,
                updatedAt: res.conversation.updatedAt,
              }
            : c
        )
      )
      setShowManageGroup(false)
      toast.success('群聊已更新')
    } catch (e) {
      toast.error('更新失败', { description: (e as Error).message })
    } finally {
      setUpdatingGroup(false)
    }
  }

  // 确认删除群聊
  const handleConfirmDeleteGroup = async () => {
    if (!deleteGroupConvId) return
    setDeletingGroup(true)
    try {
      await api(`/api/group-chat/${deleteGroupConvId}`, { method: 'DELETE' })
      setGroupConversations((prev) => prev.filter((c) => c.id !== deleteGroupConvId))
      if (selectedGroupConvId === deleteGroupConvId) {
        setSelectedGroupConvId(null)
        setCurrentGroupConv(null)
        setGroupMessages([])
      }
      if (showManageGroup && managingConvId === deleteGroupConvId) {
        setShowManageGroup(false)
      }
      toast.success('群聊已删除')
      setDeleteGroupConvId(null)
    } catch (e) {
      toast.error('删除失败', { description: (e as Error).message })
    } finally {
      setDeletingGroup(false)
    }
  }

  // 切换新建群聊 agent 选择
  const toggleCreateGroupAgent = (id: string) => {
    setCreateGroupAgentIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  // 切换管理群聊 agent 选择
  const toggleManageGroupAgent = (id: string) => {
    setManageGroupAgentIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  // 从对话创建任务
  const handleCreateTask = async () => {
    if (!currentAgent || !currentConv) return
    // 取最后几条消息作为上下文
    const recentMsgs = messages.slice(-4).map(m => `${m.role}: ${m.content.slice(0, 200)}`).join('\n')
    try {
      const res = await api<{ task: { id: string; title: string } }>('/api/tasks', {
        method: 'POST',
        body: JSON.stringify({
          agentId: currentAgent.id,
          title: input.trim() || `基于对话：${currentConv.title}`,
          description: `从对话「${currentConv.title}」创建\n\n对话上下文：\n${recentMsgs}`,
          priority: 'medium',
        }),
      })
      toast.success('任务已创建', { description: res.task.title })
      setInput('')
    } catch (e) {
      toast.error('创建任务失败', { description: (e as Error).message })
    }
  }

  // ---------- 加载中 ----------
  if (loadingAgents) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-[18rem_1fr] gap-4 h-[calc(100vh-9rem)]">
        <Skeleton className="h-full rounded-xl" />
        <Skeleton className="h-full rounded-xl" />
      </div>
    )
  }

  // ---------- 无智能体 ----------
  if (!currentAgent) {
    return (
      <div className="flex h-[calc(100vh-9rem)] items-center justify-center p-4">
        <EmptyState
          icon={<Bot className="h-8 w-8" />}
          title="还没有可对话的智能体"
          description="请先到「智能体管理」创建一个，再来这里开始对话。"
          action={
            <Button
              onClick={() => useAppStore.getState().setView('agents')}
              className="bg-gradient-to-br from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white"
            >
              <Bot className="h-4 w-4 mr-1.5" />
              前往智能体管理
            </Button>
          }
        />
      </div>
    )
  }

  const agentInfo = getAgentTypeInfo(currentAgent.type)
  const AgentIcon = TYPE_ICON_MAP[agentInfo.icon] ?? Bot

  // ============ 侧边栏内容（桌面 aside / 移动 Sheet 共用） ============
  const renderSidebarContent = () => (
    <>
      {/* 模式切换：单聊 / 群聊 */}
      <div className="p-3 border-b border-border">
        <div
          className="flex items-center gap-1 rounded-lg border border-border bg-muted/30 p-0.5"
          role="tablist"
          aria-label="对话模式切换"
        >
          <button
            type="button"
            role="tab"
            aria-selected={!groupMode}
            onClick={() => setGroupMode(false)}
            className={cn('flex-1 flex items-center justify-center gap-1 rounded px-2 py-1 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40',
              !groupMode ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}
          >
            <Bot className="h-3 w-3" /> 单智能体
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={groupMode}
            onClick={() => setGroupMode(true)}
            className={cn('flex-1 flex items-center justify-center gap-1 rounded px-2 py-1 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-violet-500/40',
              groupMode ? 'bg-violet-500 text-white' : 'text-muted-foreground hover:text-foreground')}
          >
            <Users className="h-3 w-3" /> 群聊
          </button>
        </div>
      </div>

      {/* 单聊模式：智能体选择 + 会话列表 */}
      {!groupMode && (
      <div className="p-3 border-b border-border space-y-2">
        <Select value={currentAgent.id} onValueChange={handleAgentChange}>
          <SelectTrigger className="h-9" aria-label="选择智能体">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {agents.map((a) => {
              const info = getAgentTypeInfo(a.type)
              const Icon = TYPE_ICON_MAP[info.icon] ?? Bot
              return (
                <SelectItem key={a.id} value={a.id}>
                  <span className="inline-flex items-center gap-2">
                    <span
                      className={cn(
                        'flex h-4 w-4 items-center justify-center rounded bg-gradient-to-br text-white',
                        info.gradient
                      )}
                    >
                      <Icon className="h-2.5 w-2.5" />
                    </span>
                    <span className="truncate">{a.name}</span>
                  </span>
                </SelectItem>
              )
            })}
          </SelectContent>
        </Select>

        <Button
          onClick={handleNewConversation}
          size="sm"
          className="w-full h-8 bg-gradient-to-br from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white focus-visible:ring-2 focus-visible:ring-emerald-500/40"
        >
          <Plus className="h-3.5 w-3.5 mr-1" />
          新建会话
        </Button>
      </div>
      )}

      {/* 群聊模式：新建群聊按钮 */}
      {groupMode && (
        <div className="p-3 border-b border-border">
          <Button
            onClick={() => setShowCreateGroup(true)}
            size="sm"
            className="w-full h-8 bg-gradient-to-br from-violet-500 to-purple-600 hover:from-violet-600 hover:to-purple-700 text-white focus-visible:ring-2 focus-visible:ring-violet-500/40"
          >
            <Plus className="h-3.5 w-3.5 mr-1" />
            新建群聊
          </Button>
        </div>
      )}

        {/* 会话列表（单智能体 / 群聊 条件渲染） */}
        <div className="flex-1 min-h-0">
          <ScrollArea className="h-full">
            {groupMode ? (
              /* 群聊会话列表 */
              loadingGroupConvs ? (
                <SectionSkeleton rows={4} className="p-3" />
              ) : groupConversations.length === 0 ? (
                <EmptyState
                  compact
                  icon={<Users className="h-6 w-6" />}
                  title="暂无群聊"
                  description="点击上方按钮新建一个群聊，邀请多个智能体协作"
                  action={
                    <Button
                      size="sm"
                      onClick={() => setShowCreateGroup(true)}
                      className="h-7 gap-1 bg-gradient-to-br from-violet-500 to-purple-600 hover:from-violet-600 hover:to-purple-700 text-white focus-visible:ring-2 focus-visible:ring-violet-500/40"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      新建群聊
                    </Button>
                  }
                />
              ) : (
                <div className="p-2 space-y-1">
                  {groupConversations.map((conv) => (
                    <GroupConvCard
                      key={conv.id}
                      conv={conv}
                      active={conv.id === selectedGroupConvId}
                      onSelect={() => {
                        setSelectedGroupConvId(conv.id)
                        setMobileSidebarOpen(false)
                      }}
                      onDelete={() => setDeleteGroupConvId(conv.id)}
                      onManage={() => handleOpenManageGroup(conv)}
                    />
                  ))}
                </div>
              )
            ) : loadingConvs ? (
              <SectionSkeleton rows={4} className="p-3" />
            ) : conversations.length === 0 ? (
              <EmptyState
                compact
                icon={<MessageSquare className="h-6 w-6" />}
                title="暂无会话"
                description="点击下方按钮开始一段新对话"
                action={
                  <Button
                    size="sm"
                    onClick={handleNewConversation}
                    className="h-7 gap-1 bg-gradient-to-br from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white focus-visible:ring-2 focus-visible:ring-emerald-500/40"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    新建会话
                  </Button>
                }
              />
            ) : (
              <div className="p-2 space-y-1">
                {conversations.map((conv) => {
                  const active = conv.id === selectedConversationId
                  return (
                    <div
                      key={conv.id}
                      onClick={() => {
                        setSelectedConversationId(conv.id)
                        setMobileSidebarOpen(false)
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          setSelectedConversationId(conv.id)
                          setMobileSidebarOpen(false)
                        }
                      }}
                      role="button"
                      tabIndex={0}
                      aria-label={`打开会话 ${conv.title}`}
                      className={cn(
                        'group relative w-full rounded-lg border p-2.5 text-left cursor-pointer transition-all outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40',
                        active
                          ? 'border-emerald-500/50 bg-emerald-500/10'
                          : 'border-transparent hover:border-border hover:bg-accent/50'
                      )}
                    >
                      <div className="flex items-start gap-2">
                        <div
                          className={cn(
                            'mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded bg-gradient-to-br text-white',
                            agentInfo.gradient
                          )}
                        >
                          <AgentIcon className="h-3 w-3" />
                        </div>
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <p className="text-xs font-medium truncate">{conv.title}</p>
                          <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
                            <span className="inline-flex items-center gap-0.5">
                              <Hash className="h-2.5 w-2.5" />
                              {conv._count?.messages ?? 0}
                            </span>
                            <span className="inline-flex items-center gap-0.5">
                              <Clock className="h-2.5 w-2.5" />
                              {formatTime(conv.updatedAt)}
                            </span>
                          </div>
                        </div>
                        <button
                          onClick={(e) => {
                            e.stopPropagation()
                            setDeleteConvId(conv.id)
                          }}
                          className="opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-destructive rounded p-0.5 outline-none focus-visible:ring-2 focus-visible:ring-destructive/40"
                          aria-label={`删除会话 ${conv.title}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </ScrollArea>
        </div>
    </>
  )

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[18rem_1fr] gap-4 h-[calc(100vh-9rem)]">
      {/* ============ 左侧栏（桌面） ============ */}
      <aside className="hidden lg:flex flex-col rounded-xl border border-border bg-card/50 overflow-hidden">
        {renderSidebarContent()}
      </aside>

      {/* ============ 左侧栏（移动端抽屉） ============ */}
      <Sheet open={isMobile && mobileSidebarOpen} onOpenChange={setMobileSidebarOpen}>
        <SheetContent
          side="left"
          className="w-[85%] max-w-xs p-0 flex flex-col gap-0"
          aria-describedby="mobile-sidebar-desc"
        >
          <SheetHeader className="sr-only">
            <SheetTitle>会话列表</SheetTitle>
            <SheetDescription id="mobile-sidebar-desc">
              选择一个会话或新建对话，点击任一会话即可关闭抽屉
            </SheetDescription>
          </SheetHeader>
          <div className="flex flex-col flex-1 overflow-hidden bg-card/50">
            {renderSidebarContent()}
          </div>
        </SheetContent>
      </Sheet>

      {/* ============ 右侧主区 ============ */}
      <section className="flex flex-col rounded-xl border border-border bg-card/30 overflow-hidden">
        {/* 顶部：会话标题 + 智能体信息 */}
        <header className="flex items-center justify-between gap-2 sm:gap-3 border-b border-border px-3 sm:px-4 py-3 bg-card/60">
          {/* 移动端侧边栏触发按钮 */}
          <Button
            variant="outline"
            size="icon"
            className="lg:hidden h-8 w-8 shrink-0 focus-visible:ring-2 focus-visible:ring-emerald-500/40"
            onClick={() => setMobileSidebarOpen(true)}
            aria-label="打开会话列表"
          >
            <PanelLeft className="h-4 w-4" />
          </Button>
          {groupMode ? (
            /* 群聊 header */
            <>
              <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
                <div
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-violet-500 to-purple-600 text-white shadow-sm"
                  aria-hidden="true"
                >
                  <Users className="h-4.5 w-4.5" />
                </div>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold truncate">
                      {currentGroupConv?.title ?? '群聊'}
                    </h3>
                    <Badge variant="outline" className="h-4 text-[10px] px-1.5 font-normal shrink-0">
                      群聊 · {currentGroupConv?.agents.length ?? 0} 个智能体
                    </Badge>
                  </div>
                  {currentGroupConv ? (
                    <div className="flex items-center gap-0.5 overflow-x-auto scrollbar-thin flex-nowrap">
                      {currentGroupConv.agents.slice(0, 6).map((a, i) => {
                        const info = getAgentTypeInfo(a.type)
                        const Icon = TYPE_ICON_MAP[info.icon] ?? Bot
                        return (
                          <span
                            key={a.id}
                            title={a.name}
                            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-muted/60 pl-0.5 pr-1.5 py-0.5 text-[10px]"
                            style={{ marginLeft: i > 0 ? -4 : 0 }}
                          >
                            <span className={cn('flex h-3.5 w-3.5 items-center justify-center rounded-full bg-gradient-to-br text-white', info.gradient)}>
                              <Icon className="h-2 w-2" />
                            </span>
                            <span className="truncate max-w-[60px]">{a.name}</span>
                          </span>
                        )
                      })}
                      {currentGroupConv.agents.length > 6 && (
                        <span className="text-[10px] text-muted-foreground ml-1 shrink-0">
                          +{currentGroupConv.agents.length - 6}
                        </span>
                      )}
                    </div>
                  ) : (
                    <p className="text-[11px] text-muted-foreground truncate">
                      从左侧选择一个群聊，或点击新建
                    </p>
                  )}
                </div>
              </div>
              {currentGroupConv && (
                <div className="flex items-center gap-1 shrink-0">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 gap-1 focus-visible:ring-2 focus-visible:ring-violet-500/40"
                    onClick={() => handleOpenManageGroup(currentGroupConv)}
                    aria-label="管理群聊"
                  >
                    <Settings className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">管理</span>
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-8 w-8 p-0 text-destructive hover:bg-destructive hover:text-destructive-foreground focus-visible:ring-2 focus-visible:ring-destructive/40"
                    onClick={() => setDeleteGroupConvId(currentGroupConv.id)}
                    aria-label="删除群聊"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              )}
            </>
          ) : (
            /* 单智能体 header */
            <>
              <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                <div
                  className={cn(
                    'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br text-white shadow-sm',
                    agentInfo.gradient
                  )}
                  aria-hidden="true"
                >
                  <AgentIcon className="h-4.5 w-4.5" />
                </div>
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold truncate">
                      {currentConv?.title ?? `与 ${currentAgent.name} 对话`}
                    </h3>
                    {currentConv && (
                      <Badge variant="outline" className="h-4 text-[10px] px-1.5 font-normal shrink-0">
                        {agentInfo.label}
                      </Badge>
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground truncate">
                    {currentAgent.description}
                    <span className="ml-2 text-muted-foreground/70 hidden sm:inline">
                      · 温度 {currentAgent.temperature.toFixed(2)}
                    </span>
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {currentConv && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-8 text-destructive hover:bg-destructive hover:text-destructive-foreground focus-visible:ring-2 focus-visible:ring-destructive/40"
                    onClick={() => setDeleteConvId(currentConv.id)}
                    aria-label="删除当前会话"
                  >
                    <Trash2 className="h-3.5 w-3.5 mr-1" />
                    <span className="hidden sm:inline">删除</span>
                  </Button>
                )}
                {currentConv && currentAgent && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 gap-1 border-violet-500/30 text-violet-600 dark:text-violet-400 hover:bg-violet-500/10 focus-visible:ring-2 focus-visible:ring-violet-500/40"
                    onClick={() => handleCreateTask()}
                    title="从对话内容创建任务"
                    aria-label="从对话内容创建任务"
                  >
                    <CheckSquare className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">创建任务</span>
                  </Button>
                )}
              </div>
            </>
          )}
        </header>

        {/* 消息列表 */}
        <div className="flex-1 min-h-0">
          {groupMode ? (
            /* 群聊消息区 */
            !currentGroupConv ? (
              <EmptyGroupChat
                hasConversations={groupConversations.length > 0}
                onCreate={() => setShowCreateGroup(true)}
              />
            ) : loadingGroupMsgs ? (
              <LoadingState rows={4} title="加载群聊消息…" />
            ) : loadGroupError ? (
              <ErrorState
                title="加载群聊消息失败"
                description={loadGroupError}
                onRetry={() => currentGroupConv && loadGroupConversation(currentGroupConv.id)}
              />
            ) : (
              <ScrollArea className="h-full">
                <div className="space-y-4 p-4 pb-6">
                  {groupMessages.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-16 text-center">
                      <Users className="h-12 w-12 text-violet-500/30 mb-3" />
                      <p className="text-sm font-medium">开始群聊对话</p>
                      <p className="text-xs text-muted-foreground mt-1 max-w-sm">
                        发送一条消息，{currentGroupConv.agents.length} 个智能体将依次回复。后发言的智能体能看到前面智能体的回答，会从不同视角补充。
                      </p>
                      <div className="mt-3 flex flex-wrap gap-1.5 justify-center max-w-md">
                        {currentGroupConv.agents.slice(0, 6).map((a) => {
                          const info = getAgentTypeInfo(a.type)
                          const Icon = TYPE_ICON_MAP[info.icon] ?? Bot
                          return (
                            <span key={a.id} className="inline-flex items-center gap-1 rounded-full border border-border bg-card/40 px-2 py-0.5 text-[10px]">
                              <span className={cn('flex h-3 w-3 items-center justify-center rounded-full bg-gradient-to-br text-white', info.gradient)}>
                                <Icon className="h-2 w-2" />
                              </span>
                              {a.name}
                            </span>
                          )
                        })}
                      </div>
                    </div>
                  ) : (
                    groupMessages.map((msg) => (
                      <GroupMessageBubble
                        key={msg.id}
                        message={msg}
                        agentType={getAgentTypeById(msg.agentId)}
                      />
                    ))
                  )}
                  {sending && <GroupTypingIndicator agents={currentGroupConv.agents} />}
                  <div ref={messagesEndRef} />
                </div>
              </ScrollArea>
            )
          ) : !currentConv ? (
            <EmptyChat
              agentName={currentAgent.name}
              agentType={currentAgent.type}
              onPick={(text) => {
                // 没有会话时，先新建再发送
                handleNewConversation().then(() => {
                  // 等下一次渲染 selectedConversationId 就绪后发送
                  setTimeout(() => handleSend(text), 100)
                })
              }}
            />
          ) : loadingMsgs ? (
            <LoadingState rows={3} title="加载消息…" />
          ) : loadError ? (
            <ErrorState
              title="加载消息失败"
              description={loadError}
              onRetry={() => currentConv && loadConversation(currentConv.id)}
            />
          ) : (
            <ScrollArea className="h-full">
              <div className="space-y-4 p-4 pb-6">
                {messages.length === 0 ? (
                  <EmptyMessages
                    agentName={currentAgent.name}
                    agentType={currentAgent.type}
                    onPick={(text) => handleSend(text)}
                  />
                ) : (
                  messages.map((msg) => (
                    <MessageBubble key={msg.id} message={msg} agentName={currentAgent.name} agentType={currentAgent.type} />
                  ))
                )}
                {sending && !messages.some(m => m.isStreaming) && <TypingIndicator agentName={currentAgent.name} agentType={currentAgent.type} />}
                <div ref={messagesEndRef} />
              </div>
            </ScrollArea>
          )}
        </div>

        {/* 底部输入区 */}
        {(currentConv || (groupMode && currentGroupConv)) && (
          <footer className="border-t border-border p-3 bg-card/60">
            {/* 已上传文件展示（仅单聊） */}
            {!groupMode && uploadedFile && (
              <div className="mb-2 flex items-center gap-2 rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-2.5 py-1.5">
                <FileText className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="text-xs truncate flex-1">{uploadedFile.name}</span>
                <span className="text-[10px] text-muted-foreground shrink-0">{(uploadedFile.size / 1024).toFixed(1)}KB</span>
                <button
                  onClick={() => setUploadedFile(null)}
                  className="text-muted-foreground hover:text-rose-500 rounded p-0.5 outline-none focus-visible:ring-2 focus-visible:ring-rose-500/40"
                  aria-label={`移除已上传文件 ${uploadedFile.name}`}
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            )}
            {/* 快捷指令栏（仅单聊） */}
            {!groupMode && (
              <div
                className="mb-1.5 flex items-center gap-1 overflow-x-auto sm:flex-wrap sm:overflow-visible scrollbar-thin"
                role="toolbar"
                aria-label="快捷指令"
              >
                {[
                  { cmd: 'search', label: '/搜索', icon: Search },
                  { cmd: 'summarize', label: '/总结', icon: Hash },
                  { cmd: 'translate', label: '/翻译', icon: Hash },
                  { cmd: 'code', label: '/代码', icon: Hash },
                  { cmd: 'analyze', label: '/分析', icon: Hash },
                  { cmd: 'brainstorm', label: '/头脑风暴', icon: Hash },
                  { cmd: 'task', label: '/建任务', icon: CheckSquare },
                ].map(({ cmd, label, icon: Icon }) => (
                  <button
                    key={cmd}
                    type="button"
                    onClick={() => handleQuickCommand(cmd)}
                    disabled={sending}
                    aria-label={`快捷指令 ${label}`}
                    className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border bg-muted/30 px-2 py-0.5 text-[10px] text-muted-foreground hover:bg-emerald-500/10 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors disabled:opacity-50 outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40"
                  >
                    <Icon className="h-2.5 w-2.5" />
                    {label}
                  </button>
                ))}
              </div>
            )}
            <div className="relative">
              {/* @ 提及选择器（单聊：工作流+智能体；群聊：仅群聊成员智能体） */}
              {mentionQuery !== null && mentionCandidates.length > 0 && (
                <div className="absolute bottom-full left-0 right-0 mb-1 rounded-lg border border-border bg-popover shadow-lg overflow-hidden z-20 max-h-60 overflow-y-auto scrollbar-thin">
                  <div className="px-2 py-1 text-[10px] text-muted-foreground border-b border-border bg-muted/30">
                    {groupMode
                      ? '@ 提及群聊智能体（仅被 @ 的智能体回复 · ↑↓ 选择 · Enter 确认 · Esc 取消）'
                      : '@ 提及工作流或智能体（↑↓ 选择 · Enter 确认 · Esc 取消）'}
                  </div>
                  {mentionCandidates.map((c, i) => (
                    <button
                      key={c.id + i}
                      type="button"
                      onMouseDown={(e) => { e.preventDefault(); insertMention(c.name) }}
                      onClick={(e) => { e.preventDefault(); insertMention(c.name) }}
                      className={cn(
                        'flex w-full items-center gap-2 px-2.5 py-1.5 text-left transition-colors',
                        i === mentionIndex ? 'bg-emerald-500/10' : 'hover:bg-muted/60'
                      )}
                    >
                      <div className={cn(
                        'flex h-6 w-6 shrink-0 items-center justify-center rounded text-[10px] font-bold',
                        c.kind === 'workflow' ? 'bg-violet-500/10 text-violet-600 dark:text-violet-400' : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                      )}>
                        {c.kind === 'workflow' ? 'WF' : <Bot className="h-3 w-3" />}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-medium truncate">{c.name}</span>
                          <span className={cn(
                            'text-[9px] px-1 rounded shrink-0',
                            c.kind === 'workflow' ? 'bg-violet-500/10 text-violet-600 dark:text-violet-400' : 'bg-muted text-muted-foreground'
                          )}>
                            {c.kind === 'workflow' ? '工作流' : '智能体'}
                          </span>
                        </div>
                        <div className="text-[10px] text-muted-foreground truncate">
                          {c.kind === 'workflow' ? `${c.nodeCount} 节点 · ${c.description || '多智能体协作'}` : c.description}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
              <Textarea
                ref={textareaRef}
                value={input}
                onChange={handleInputChange}
                onKeyDown={handleKeyDown}
                placeholder={groupMode
                  ? `向「${currentGroupConv?.title ?? '群聊'}」发送消息…  必须 @智能体名 指定回复者（未被@不响应）  (Enter 发送)`
                  : `向 ${currentAgent?.name ?? '助手'} 发送消息…  @提及工作流  /快捷指令  (Enter 发送)`
                }
                rows={2}
                disabled={sending}
                aria-label="消息输入框"
                className="min-h-[56px] max-h-32 resize-none pr-20 sm:pr-28 text-sm"
              />
              <div className="absolute right-2 bottom-2 flex items-center gap-1">
                {/* 文件上传（仅单聊） */}
                {!groupMode && (
                  <>
                    <input
                      type="file"
                      ref={fileInputRef}
                      className="hidden"
                      onChange={handleFileUpload}
                      accept=".txt,.md,.json,.csv,.tsv,.xml,.yaml,.yml,.js,.ts,.py,.go,.rs,.java,.c,.cpp,.h,.sh,.sql,.html,.css,image/*,.pdf"
                    />
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 w-7 p-0 text-muted-foreground focus-visible:ring-2 focus-visible:ring-emerald-500/40"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={sending}
                      aria-label="上传文件"
                      title="上传文件"
                    >
                      <Paperclip className="h-3.5 w-3.5" />
                    </Button>
                    {/* 联网检索 */}
                    <Button
                      size="sm"
                      variant="ghost"
                      className={cn('h-7 w-7 p-0 focus-visible:ring-2 focus-visible:ring-emerald-500/40', webSearchEnabled ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground')}
                      onClick={() => setWebSearchEnabled(!webSearchEnabled)}
                      disabled={sending}
                      aria-label={webSearchEnabled ? '关闭联网检索' : '开启联网检索'}
                      aria-pressed={webSearchEnabled}
                      title={webSearchEnabled ? '联网检索已开启' : '点击开启联网检索'}
                    >
                      <Globe className="h-3.5 w-3.5" />
                    </Button>
                  </>
                )}
                {input && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 w-7 p-0 text-muted-foreground focus-visible:ring-2 focus-visible:ring-emerald-500/40"
                    onClick={handleClearInput}
                    disabled={sending}
                    aria-label="清空输入"
                  >
                    <Eraser className="h-3.5 w-3.5" />
                  </Button>
                )}
                <Button
                  size="sm"
                  onClick={() => groupMode ? handleGroupSend() : handleSend()}
                  disabled={!input.trim() || sending || (groupMode && !currentGroupConv)}
                  aria-label="发送消息"
                  className={cn(
                    'h-7 text-white focus-visible:ring-2 focus-visible:ring-emerald-500/40',
                    groupMode
                      ? 'bg-gradient-to-br from-violet-500 to-purple-600 hover:from-violet-600 hover:to-purple-700'
                      : 'bg-gradient-to-br from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700'
                  )}
                >
                  <Send className="h-3.5 w-3.5 mr-1" />
                  发送
                </Button>
              </div>
            </div>
            <div className="mt-1.5 flex items-center justify-between text-[10px] text-muted-foreground">
              <span className="flex items-center gap-2 min-w-0">
                <span className="shrink-0">Enter 发送 · Shift+Enter 换行</span>
                {groupMode ? (
                  <span className="text-violet-600 dark:text-violet-400 shrink-0 hidden sm:inline">· 群聊模式：智能体依次回复</span>
                ) : (
                  <>
                    <span className="text-emerald-600 dark:text-emerald-400 shrink-0 hidden sm:inline">· @工作流</span>
                    <span className="text-cyan-600 dark:text-cyan-400 shrink-0 hidden sm:inline">· /指令</span>
                    <span className="text-violet-600 dark:text-violet-400 shrink-0 hidden md:inline">· 创建任务</span>
                    <span className="text-amber-600 dark:text-amber-400 shrink-0 hidden md:inline">· 📎文件上传</span>
                    {webSearchEnabled && <span className="text-violet-600 dark:text-violet-400 shrink-0">· 🌐联网</span>}
                  </>
                )}
              </span>
              <span className="tabular-nums shrink-0">{input.length} 字</span>
            </div>
          </footer>
        )}
      </section>

      {/* 删除单智能体会话确认 */}
      <AlertDialog open={!!deleteConvId} onOpenChange={(o) => !o && setDeleteConvId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认删除该会话？</AlertDialogTitle>
            <AlertDialogDescription>
              会话中的全部消息将被永久删除，操作不可恢复。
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

      {/* 删除群聊确认 */}
      <AlertDialog open={!!deleteGroupConvId} onOpenChange={(o) => !o && setDeleteGroupConvId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认删除该群聊？</AlertDialogTitle>
            <AlertDialogDescription>
              群聊中的全部消息将被永久删除，操作不可恢复。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingGroup}>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmDeleteGroup}
              disabled={deletingGroup}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              {deletingGroup ? '删除中…' : '确认删除'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 新建群聊 Dialog */}
      <Dialog open={showCreateGroup} onOpenChange={setShowCreateGroup}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>新建群聊</DialogTitle>
            <DialogDescription>
              选择至少 2 个智能体参与群聊，每个智能体将依次回复你的消息
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="group-title">群聊标题</Label>
              <Input
                id="group-title"
                value={createGroupTitle}
                onChange={(e) => setCreateGroupTitle(e.target.value)}
                placeholder="留空将自动用智能体名拼接"
                maxLength={50}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="group-desc">群聊描述（可选）</Label>
              <Input
                id="group-desc"
                value={createGroupDesc}
                onChange={(e) => setCreateGroupDesc(e.target.value)}
                placeholder="例如：研究分析协作群"
                maxLength={100}
              />
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label>参与智能体</Label>
                <span className={cn(
                  'text-[10px]',
                  createGroupAgentIds.size >= 2 ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground'
                )}>
                  已选 {createGroupAgentIds.size} / 至少 2 个
                </span>
              </div>
              <ScrollArea className="h-64 rounded-lg border border-border">
                <div className="p-2 space-y-1">
                  {agents.length === 0 ? (
                    <p className="text-xs text-muted-foreground text-center py-8">暂无可用智能体</p>
                  ) : (
                    agents.map((a) => {
                      const info = getAgentTypeInfo(a.type)
                      const Icon = TYPE_ICON_MAP[info.icon] ?? Bot
                      const checked = createGroupAgentIds.has(a.id)
                      const disabled = a.status !== 'active'
                      return (
                        <label
                          key={a.id}
                          className={cn(
                            'flex items-center gap-2 rounded-md border px-2 py-1.5 cursor-pointer transition-colors',
                            checked ? 'border-violet-500 bg-violet-500/10' : 'border-transparent hover:bg-muted/60',
                            disabled && 'opacity-50 cursor-not-allowed'
                          )}
                        >
                          <Checkbox
                            checked={checked}
                            disabled={disabled}
                            onCheckedChange={() => toggleCreateGroupAgent(a.id)}
                          />
                          <span className={cn('flex h-6 w-6 shrink-0 items-center justify-center rounded bg-gradient-to-br text-white', info.gradient)}>
                            <Icon className="h-3 w-3" />
                          </span>
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-medium truncate">{a.name}</p>
                            <p className="text-[10px] text-muted-foreground truncate">{a.description || info.description}</p>
                          </div>
                          <Badge variant="outline" className="h-4 text-[10px] px-1.5 font-normal shrink-0">
                            {info.label}
                          </Badge>
                        </label>
                      )
                    })
                  )}
                </div>
              </ScrollArea>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowCreateGroup(false)} disabled={creatingGroup}>
              取消
            </Button>
            <Button
              onClick={handleCreateGroup}
              disabled={creatingGroup || createGroupAgentIds.size < 2}
              className="bg-gradient-to-br from-violet-500 to-purple-600 hover:from-violet-600 hover:to-purple-700 text-white"
            >
              {creatingGroup ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> 创建中…
                </>
              ) : (
                <>
                  <Plus className="h-3.5 w-3.5 mr-1" /> 创建群聊
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 管理群聊 Dialog */}
      <Dialog open={showManageGroup} onOpenChange={setShowManageGroup}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>管理群聊</DialogTitle>
            <DialogDescription>
              修改标题、描述，或调整参与成员（至少保留 2 个）
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="manage-title">群聊标题</Label>
              <Input
                id="manage-title"
                value={manageGroupTitle}
                onChange={(e) => setManageGroupTitle(e.target.value)}
                maxLength={50}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="manage-desc">群聊描述</Label>
              <Input
                id="manage-desc"
                value={manageGroupDesc}
                onChange={(e) => setManageGroupDesc(e.target.value)}
                maxLength={100}
              />
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label>参与成员</Label>
                <span className={cn(
                  'text-[10px]',
                  manageGroupAgentIds.size >= 2 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'
                )}>
                  已选 {manageGroupAgentIds.size} / 至少 2 个
                </span>
              </div>
              <ScrollArea className="h-64 rounded-lg border border-border">
                <div className="p-2 space-y-1">
                  {agents.map((a) => {
                    const info = getAgentTypeInfo(a.type)
                    const Icon = TYPE_ICON_MAP[info.icon] ?? Bot
                    const checked = manageGroupAgentIds.has(a.id)
                    const disabled = a.status !== 'active'
                    return (
                      <label
                        key={a.id}
                        className={cn(
                          'flex items-center gap-2 rounded-md border px-2 py-1.5 cursor-pointer transition-colors',
                          checked ? 'border-violet-500 bg-violet-500/10' : 'border-transparent hover:bg-muted/60',
                          disabled && 'opacity-50 cursor-not-allowed'
                        )}
                      >
                        <Checkbox
                          checked={checked}
                          disabled={disabled}
                          onCheckedChange={() => toggleManageGroupAgent(a.id)}
                        />
                        <span className={cn('flex h-6 w-6 shrink-0 items-center justify-center rounded bg-gradient-to-br text-white', info.gradient)}>
                          <Icon className="h-3 w-3" />
                        </span>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-medium truncate">{a.name}</p>
                          <p className="text-[10px] text-muted-foreground truncate">{a.description || info.description}</p>
                        </div>
                        <Badge variant="outline" className="h-4 text-[10px] px-1.5 font-normal shrink-0">
                          {info.label}
                        </Badge>
                      </label>
                    )
                  })}
                </div>
              </ScrollArea>
            </div>
          </div>
          <DialogFooter className="sm:justify-between">
            <Button
              variant="destructive"
              onClick={() => {
                if (managingConvId) {
                  setShowManageGroup(false)
                  setDeleteGroupConvId(managingConvId)
                }
              }}
              disabled={updatingGroup}
              className="sm:mr-auto"
            >
              <Trash2 className="h-3.5 w-3.5 mr-1" />
              删除群聊
            </Button>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setShowManageGroup(false)} disabled={updatingGroup}>
                取消
              </Button>
              <Button
                onClick={handleUpdateGroup}
                disabled={updatingGroup || manageGroupAgentIds.size < 2 || !manageGroupTitle.trim()}
                className="bg-gradient-to-br from-violet-500 to-purple-600 hover:from-violet-600 hover:to-purple-700 text-white"
              >
                {updatingGroup ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> 保存中…
                  </>
                ) : (
                  <>
                    <Settings className="h-3.5 w-3.5 mr-1" /> 保存
                  </>
                )}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// ====================================================
// 群聊会话卡片（左侧栏列表项）
// ====================================================
function GroupConvCard({
  conv,
  active,
  onSelect,
  onDelete,
  onManage,
}: {
  conv: GroupConversation
  active: boolean
  onSelect: () => void
  onDelete: () => void
  onManage: () => void
}) {
  return (
    <div
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onSelect()
        }
      }}
      role="button"
      tabIndex={0}
      aria-label={`打开群聊 ${conv.title}（${conv.agents.length} 个智能体，${conv.messageCount} 条消息）`}
      className={cn(
        'group relative w-full rounded-lg border p-2.5 text-left cursor-pointer transition-all outline-none focus-visible:ring-2 focus-visible:ring-violet-500/40',
        active
          ? 'border-violet-500/50 bg-violet-500/10'
          : 'border-transparent hover:border-border hover:bg-accent/50'
      )}
    >
      <div className="flex items-start gap-2">
        {/* 重叠 agent 头像组 */}
        <div className="mt-0.5 flex shrink-0 -space-x-1.5" aria-hidden="true">
          {conv.agents.length === 0 ? (
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-muted text-muted-foreground ring-1 ring-background">
              <Users className="h-3 w-3" />
            </span>
          ) : (
            <>
              {conv.agents.slice(0, 3).map((a, i) => {
                const info = getAgentTypeInfo(a.type)
                const Icon = TYPE_ICON_MAP[info.icon] ?? Bot
                return (
                  <span
                    key={a.id}
                    className={cn(
                      'flex h-6 w-6 items-center justify-center rounded-full bg-gradient-to-br text-white ring-1 ring-background',
                      info.gradient
                    )}
                    style={{ zIndex: 10 - i }}
                    title={a.name}
                  >
                    <Icon className="h-3 w-3" />
                  </span>
                )
              })}
              {conv.agents.length > 3 && (
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-muted text-[10px] text-muted-foreground ring-1 ring-background">
                  +{conv.agents.length - 3}
                </span>
              )}
            </>
          )}
        </div>
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="text-xs font-medium truncate">{conv.title}</p>
          {conv.lastMessage ? (
            <p className="text-[10px] text-muted-foreground truncate">
              <span className="text-foreground/60">
                {conv.lastMessage.role === 'user' ? '你' : conv.lastMessage.agentName}:
              </span>{' '}
              {conv.lastMessage.content}
            </p>
          ) : (
            <p className="text-[10px] text-muted-foreground italic truncate">暂无消息</p>
          )}
          <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
            <span className="inline-flex items-center gap-0.5">
              <MessageSquare className="h-2.5 w-2.5" />
              {conv.messageCount}
            </span>
            <span className="inline-flex items-center gap-0.5">
              <Clock className="h-2.5 w-2.5" />
              {formatTime(conv.updatedAt)}
            </span>
          </div>
        </div>
        {/* 更多操作下拉 */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              onClick={(e) => e.stopPropagation()}
              className="opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-foreground p-0.5 shrink-0 rounded outline-none focus-visible:ring-2 focus-visible:ring-violet-500/40 focus-visible:opacity-100"
              aria-label={`更多操作：${conv.title}`}
            >
              <MoreVertical className="h-3.5 w-3.5" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
            <DropdownMenuItem onClick={onManage}>
              <Settings className="h-3.5 w-3.5" />
              管理 / 重命名
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={onDelete}>
              <Trash2 className="h-3.5 w-3.5" />
              删除群聊
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  )
}

// ====================================================
// 群聊消息气泡
// ====================================================
function GroupMessageBubble({
  message,
  agentType,
}: {
  message: GroupMessage
  agentType: string
}) {
  const isUser = message.role === 'user'
  const isFailed = message.status === 'failed' || message.content.startsWith('⚠️')
  const info = getAgentTypeInfo(agentType)
  const Icon = TYPE_ICON_MAP[info.icon] ?? Bot
  // 头像首字母（agent 名首字）
  const initial = message.agentName ? message.agentName.charAt(0).toUpperCase() : '?'

  return (
    <div className={cn('flex gap-2.5 stagger-in', isUser ? 'flex-row-reverse' : 'flex-row')}>
      <Avatar className="h-7 w-7 shrink-0 shadow-sm">
        {isUser ? (
          <AvatarFallback className="bg-muted text-muted-foreground text-[10px]">你</AvatarFallback>
        ) : (
          <AvatarFallback
            className={cn(
              'bg-gradient-to-br text-white text-[10px] font-semibold',
              info.gradient
            )}
          >
            {initial}
          </AvatarFallback>
        )}
      </Avatar>
      <div className={cn('max-w-[78%] space-y-1', isUser && 'items-end')}>
        <div
          className={cn(
            'text-[10px] text-muted-foreground px-1 flex items-center gap-1.5',
            isUser ? 'justify-end' : 'justify-start'
          )}
        >
          {!isUser && (
            <span className={cn('flex h-3 w-3 items-center justify-center rounded-full bg-gradient-to-br text-white', info.gradient)}>
              <Icon className="h-2 w-2" />
            </span>
          )}
          <span>{isUser ? '你' : message.agentName}</span>
          {message.createdAt && <span>· {formatTime(message.createdAt)}</span>}
          {isFailed && <AlertTriangle className="h-2.5 w-2.5 text-rose-500" />}
        </div>
        <div
          className={cn(
            'rounded-xl px-3 py-2 text-sm break-words',
            isUser
              ? 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white rounded-tr-sm whitespace-pre-wrap'
              : isFailed
                ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border border-rose-500/30 rounded-tl-sm'
                : 'bg-muted text-foreground rounded-tl-sm border border-border/50'
          )}
        >
          {isUser ? message.content : <MessageContent content={message.content} thinking={message.thinking} isStreaming={message.isStreaming} />}
        </div>
      </div>
    </div>
  )
}

// ====================================================
// 群聊打字指示器
// ====================================================
function GroupTypingIndicator({ agents }: { agents: GroupAgent[] }) {
  return (
    <div className="flex flex-col gap-2 stagger-in">
      <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground px-1">
        <Loader2 className="h-3 w-3 animate-spin text-violet-500" />
        <span>{agents.length} 个智能体正在依次思考…</span>
      </div>
      <div className="flex gap-2.5">
        <Avatar className="h-7 w-7 shrink-0">
          <AvatarFallback className="bg-muted">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
          </AvatarFallback>
        </Avatar>
        <div className="space-y-1">
          <div className="text-[10px] text-muted-foreground px-1">智能体</div>
          <div className="rounded-xl rounded-tl-sm border border-border/50 bg-muted px-3 py-2.5 flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-violet-500 animate-bounce [animation-delay:-0.3s]" />
            <span className="h-1.5 w-1.5 rounded-full bg-violet-500 animate-bounce [animation-delay:-0.15s]" />
            <span className="h-1.5 w-1.5 rounded-full bg-violet-500 animate-bounce" />
          </div>
        </div>
      </div>
    </div>
  )
}

// ====================================================
// 群聊空状态（未选择/无群聊时）
// ====================================================
function EmptyGroupChat({
  hasConversations,
  onCreate,
}: {
  hasConversations: boolean
  onCreate: () => void
}) {
  return (
    <div className="flex h-full items-center justify-center p-6">
      <div className="w-full max-w-md space-y-6 text-center">
        <div className="space-y-3">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500 to-purple-600 text-white shadow-lg">
            <Users className="h-8 w-8" />
          </div>
          <div className="space-y-1">
            <h3 className="text-lg font-semibold">多智能体群聊</h3>
            <p className="text-xs text-muted-foreground">
              {hasConversations
                ? '从左侧选择一个群聊会话，或新建一个'
                : '创建你的第一个群聊，多个智能体将依次回复你'}
            </p>
          </div>
        </div>
        <Button
          onClick={onCreate}
          className="bg-gradient-to-br from-violet-500 to-purple-600 hover:from-violet-600 hover:to-purple-700 text-white"
        >
          <Plus className="h-4 w-4 mr-1" />
          新建群聊
        </Button>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-left">
          {[
            { title: '多视角对比', desc: '同一问题，多个智能体从不同专业角度给出回复' },
            { title: '上下文感知', desc: '后发言的智能体能看到前面智能体的回复，避免重复' },
            { title: '持久化存储', desc: '所有消息存入数据库，随时回看历史' },
          ].map((f, i) => (
            <div key={i} className="rounded-lg border border-border bg-card/40 p-2.5 text-[10px]">
              <p className="font-semibold mb-1">{f.title}</p>
              <p className="text-muted-foreground leading-relaxed">{f.desc}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

// ====================================================
// 单条消息气泡
// ====================================================
function MessageBubble({
  message,
  agentName,
  agentType,
}: {
  message: Message
  agentName: string
  agentType: string
}) {
  const isUser = message.role === 'user'
  const info = getAgentTypeInfo(agentType)
  const Icon = TYPE_ICON_MAP[info.icon] ?? Bot

  return (
    <div className={cn('flex gap-2.5 stagger-in', isUser ? 'flex-row-reverse' : 'flex-row')}>
      {/* 头像 */}
      <Avatar className="h-7 w-7 shrink-0 shadow-sm">
        {isUser ? (
          <AvatarFallback className="bg-muted text-muted-foreground text-[10px]">
            你
          </AvatarFallback>
        ) : (
          <AvatarFallback
            className={cn(
              'bg-gradient-to-br text-white text-[10px]',
              info.gradient
            )}
          >
            <Icon className="h-3.5 w-3.5" />
          </AvatarFallback>
        )}
      </Avatar>

      {/* 气泡 */}
      <div className={cn('max-w-[78%] space-y-1', isUser && 'items-end')}>
        <div
          className={cn(
            'text-[10px] text-muted-foreground px-1',
            isUser ? 'text-right' : 'text-left'
          )}
        >
          {isUser ? '你' : agentName}
          {message.createdAt && (
            <span className="ml-1.5">· {formatTime(message.createdAt)}</span>
          )}
        </div>
        <div
          className={cn(
            'rounded-xl px-3 py-2 text-sm break-words',
            isUser
              ? 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white rounded-tr-sm whitespace-pre-wrap'
              : 'bg-muted text-foreground rounded-tl-sm border border-border/50'
          )}
        >
          {isUser ? message.content : <MessageContent content={message.content} thinking={message.thinking} isStreaming={message.isStreaming} />}
        </div>
      </div>
    </div>
  )
}

// ====================================================
// 打字指示器
// ====================================================
function TypingIndicator({
  agentName,
  agentType,
}: {
  agentName: string
  agentType: string
}) {
  const info = getAgentTypeInfo(agentType)
  const Icon = TYPE_ICON_MAP[info.icon] ?? Bot
  return (
    <div className="flex gap-2.5">
      <Avatar className="h-7 w-7 shrink-0 shadow-sm">
        <AvatarFallback
          className={cn('bg-gradient-to-br text-white', info.gradient)}
        >
          <Icon className="h-3.5 w-3.5" />
        </AvatarFallback>
      </Avatar>
      <div className="space-y-1">
        <div className="text-[10px] text-muted-foreground px-1">{agentName} 正在思考…</div>
        <div className="rounded-xl rounded-tl-sm border border-border/50 bg-muted px-3 py-2.5 flex items-center gap-1">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-bounce [animation-delay:-0.3s]" />
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-bounce [animation-delay:-0.15s]" />
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-bounce" />
        </div>
      </div>
    </div>
  )
}

// ====================================================
// 未选会话时的欢迎区
// ====================================================
function EmptyChat({
  agentName,
  agentType,
  onPick,
}: {
  agentName: string
  agentType: string
  onPick: (text: string) => void
}) {
  const info = getAgentTypeInfo(agentType)
  const Icon = TYPE_ICON_MAP[info.icon] ?? Bot
  const suggestions = SUGGESTIONS[agentType as AgentType] ?? SUGGESTIONS.assistant

  return (
    <div className="flex h-full items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md space-y-6 text-center">
        <div className="space-y-3">
          <div
            className={cn(
              'mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br text-white shadow-lg',
              info.gradient
            )}
            aria-hidden="true"
          >
            <Icon className="h-8 w-8" />
          </div>
          <div className="space-y-1">
            <h3 className="text-lg font-semibold">与 {agentName} 开始对话</h3>
            <p className="text-xs text-muted-foreground">{info.description}</p>
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-[11px] uppercase tracking-wide text-muted-foreground">建议提示词</p>
          <div className="grid gap-2">
            {suggestions.map((s, i) => (
              <button
                key={i}
                type="button"
                onClick={() => onPick(s)}
                aria-label={`使用建议提示词：${s}`}
                className="group flex items-center gap-2 rounded-lg border border-border bg-card/50 p-2.5 text-left text-xs transition-all hover:border-emerald-500/40 hover:bg-emerald-500/5 outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40"
              >
                <Sparkles className="h-3.5 w-3.5 text-emerald-500 shrink-0" aria-hidden="true" />
                <span className="flex-1">{s}</span>
                <ArrowRight className="h-3 w-3 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity" aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

// ====================================================
// 会话已选但无消息时的快捷提示
// ====================================================
function EmptyMessages({
  agentName,
  agentType,
  onPick,
}: {
  agentName: string
  agentType: string
  onPick: (text: string) => void
}) {
  const suggestions = SUGGESTIONS[agentType as AgentType] ?? SUGGESTIONS.assistant
  return (
    <div className="space-y-3 py-4">
      <p className="text-center text-xs text-muted-foreground">
        欢迎和 {agentName} 开始全新对话，试试这些：
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        {suggestions.map((s, i) => (
          <button
            key={i}
            type="button"
            onClick={() => onPick(s)}
            aria-label={`使用建议提示词：${s}`}
            className="group rounded-lg border border-border bg-card/40 p-3 text-left text-xs transition-all hover:border-emerald-500/40 hover:bg-emerald-500/5 outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40"
          >
            <Sparkles className="h-3.5 w-3.5 text-emerald-500 mb-1.5" aria-hidden="true" />
            <p className="leading-snug">{s}</p>
          </button>
        ))}
      </div>
    </div>
  )
}
