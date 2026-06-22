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
  CheckCircle2,
  Loader2,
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
  tokens?: number
  createdAt: string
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

  // 群聊模式
  const [groupMode, setGroupMode] = useState(false)
  const [groupAgentIds, setGroupAgentIds] = useState<Set<string>>(new Set())
  const [groupMessages, setGroupMessages] = useState<Array<{ id: string; role: 'user' | 'assistant'; content: string; agentName?: string; agentType?: string }>>([])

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
    try {
      const res = await api<{ conversation: Conversation & { messages: Message[] } }>(
        `/api/conversations/${convId}`
      )
      setCurrentConv(res.conversation)
      setMessages(res.conversation.messages ?? [])
    } catch (e) {
      toast.error('加载会话失败', { description: (e as Error).message })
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
  }, [messages, sending])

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
    setMessages((prev) => [...prev, optimisticUser])
    setInput('')
    setSending(true)

    try {
      const res = await api<{ userMessage: Message; assistantMessage: Message }>(
        `/api/conversations/${currentConv.id}/messages`,
        {
          method: 'POST',
          body: JSON.stringify({ content }),
        }
      )
      // 替换乐观消息为真实消息
      setMessages((prev) => [...prev.filter((m) => m.id !== optimisticUser.id), res.userMessage, res.assistantMessage])
      // 刷新会话列表（消息数 / 时间会变化）
      if (currentAgent) {
        loadConversations(currentAgent.id)
      }
    } catch (e) {
      // 移除乐观消息
      setMessages((prev) => prev.filter((m) => m.id !== optimisticUser.id))
      toast.error('发送失败', { description: (e as Error).message })
    } finally {
      setSending(false)
    }
  }

  // 计算 @ 提及候选列表
  const mentionCandidates = useMemo(() => {
    if (!mentionQuery) return []
    const q = mentionQuery.toLowerCase()
    const wfs = mentionable.workflows
      .filter((w) => w.name.toLowerCase().includes(q))
      .slice(0, 4)
      .map((w) => ({ ...w, kind: 'workflow' as const }))
    const ags = mentionable.agents
      .filter((a) => a.name.toLowerCase().includes(q))
      .slice(0, 3)
      .map((a) => ({ ...a, kind: 'agent' as const }))
    return [...wfs, ...ags]
  }, [mentionQuery, mentionable])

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
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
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

  // 群聊发送
  const handleGroupSend = async () => {
    const content = input.trim()
    if (!content || groupAgentIds.size < 1 || sending) return
    setInput('')
    setSending(true)

    // 添加用户消息
    const userMsg = { id: `g-user-${Date.now()}`, role: 'user' as const, content }
    setGroupMessages(prev => [...prev, userMsg])

    try {
      const res = await api<{
        replies: Array<{ agentId: string; agentName: string; agentType: string; reply: string; status: string }>
        totalAgents: number
      }>('/api/group-chat', {
        method: 'POST',
        body: JSON.stringify({ agentIds: Array.from(groupAgentIds), message: content }),
      })

      // 依次添加每个智能体的回复
      for (const r of res.replies) {
        setGroupMessages(prev => [...prev, {
          id: `g-${r.agentId}-${Date.now()}`,
          role: 'assistant',
          content: r.reply,
          agentName: r.agentName,
          agentType: r.agentType,
        }])
      }
    } catch (e) {
      toast.error('群聊失败', { description: (e as Error).message })
    } finally {
      setSending(false)
    }
  }

  // 切换群聊智能体选择
  const toggleGroupAgent = (id: string) => {
    setGroupAgentIds(prev => {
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
      <div className="flex h-[calc(100vh-9rem)] items-center justify-center">
        <div className="text-center space-y-3">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-muted/60 text-muted-foreground">
            <Bot className="h-7 w-7" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-medium">还没有可对话的智能体</p>
            <p className="text-xs text-muted-foreground">请先到「智能体管理」创建一个。</p>
          </div>
        </div>
      </div>
    )
  }

  const agentInfo = getAgentTypeInfo(currentAgent.type)
  const AgentIcon = TYPE_ICON_MAP[agentInfo.icon] ?? Bot

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[18rem_1fr] gap-4 h-[calc(100vh-9rem)]">
      {/* ============ 左侧栏 ============ */}
      <aside className="flex flex-col rounded-xl border border-border bg-card/50 overflow-hidden">
        {/* 模式切换：单聊 / 群聊 */}
        <div className="p-3 border-b border-border">
          <div className="flex items-center gap-1 rounded-lg border border-border bg-muted/30 p-0.5">
            <button
              onClick={() => { setGroupMode(false); setGroupMessages([]) }}
              className={cn('flex-1 flex items-center justify-center gap-1 rounded px-2 py-1 text-xs font-medium transition-colors',
                !groupMode ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}
            >
              <Bot className="h-3 w-3" /> 单智能体
            </button>
            <button
              onClick={() => { setGroupMode(true); setGroupMessages([]) }}
              className={cn('flex-1 flex items-center justify-center gap-1 rounded px-2 py-1 text-xs font-medium transition-colors',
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
            <SelectTrigger className="h-9">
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
            className="w-full h-8 bg-gradient-to-br from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white"
          >
            <Plus className="h-3.5 w-3.5 mr-1" />
            新建会话
          </Button>
        </div>
        )}

        {/* 群聊模式：智能体多选 */}
        {groupMode && (
          <div className="p-3 border-b border-border space-y-2">
            <p className="text-xs font-medium text-violet-600 dark:text-violet-400">选择参与群聊的智能体</p>
            <div className="space-y-1 max-h-64 overflow-y-auto scrollbar-thin">
              {agents.map(a => {
                const info = getAgentTypeInfo(a.type)
                const selected = groupAgentIds.has(a.id)
                return (
                  <button
                    key={a.id}
                    onClick={() => toggleGroupAgent(a.id)}
                    className={cn(
                      'flex w-full items-center gap-2 rounded-lg border px-2 py-1.5 text-xs transition-colors',
                      selected ? 'border-violet-500 bg-violet-500/10 text-violet-600 dark:text-violet-400' : 'border-border hover:bg-muted/60'
                    )}
                  >
                    <span className={cn('h-1.5 w-1.5 rounded-full bg-gradient-to-br', info.gradient)} />
                    <span className="truncate flex-1 text-left">{a.name}</span>
                    {selected && <CheckCircle2 className="h-3 w-3 shrink-0" />}
                  </button>
                )
              })}
            </div>
            <p className="text-[10px] text-muted-foreground">已选 {groupAgentIds.size} 个智能体</p>
          </div>
        )}

        {/* 会话列表 */}
        <div className="flex-1 min-h-0">
          <ScrollArea className="h-full">
            {loadingConvs ? (
              <div className="p-3 space-y-2">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Skeleton key={i} className="h-16 w-full rounded-lg" />
                ))}
              </div>
            ) : conversations.length === 0 ? (
              <div className="p-4 text-center space-y-1">
                <MessageSquare className="h-5 w-5 mx-auto text-muted-foreground" />
                <p className="text-xs text-muted-foreground">暂无会话</p>
                <p className="text-[10px] text-muted-foreground">点击上方按钮新建</p>
              </div>
            ) : (
              <div className="p-2 space-y-1">
                {conversations.map((conv) => {
                  const active = conv.id === selectedConversationId
                  return (
                    <div
                      key={conv.id}
                      onClick={() => setSelectedConversationId(conv.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          setSelectedConversationId(conv.id)
                        }
                      }}
                      className={cn(
                        'group relative w-full rounded-lg border p-2.5 text-left cursor-pointer transition-all',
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
                          className="opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-destructive"
                          aria-label="删除会话"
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
      </aside>

      {/* ============ 右侧主区 ============ */}
      <section className="flex flex-col rounded-xl border border-border bg-card/30 overflow-hidden">
        {/* 顶部：会话标题 + 智能体信息 */}
        <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-3 bg-card/60">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={cn(
                'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br text-white shadow-sm',
                agentInfo.gradient
              )}
            >
              <AgentIcon className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold truncate">
                  {currentConv?.title ?? `与 ${currentAgent.name} 对话`}
                </h3>
                {currentConv && (
                  <Badge variant="outline" className="h-4 text-[10px] px-1.5 font-normal">
                    {agentInfo.label}
                  </Badge>
                )}
              </div>
              <p className="text-[11px] text-muted-foreground truncate">
                {currentAgent.description}
                <span className="ml-2 text-muted-foreground/70">
                  · 温度 {currentAgent.temperature.toFixed(2)}
                </span>
              </p>
            </div>
          </div>
          {currentConv && (
            <Button
              variant="ghost"
              size="sm"
              className="h-8 text-destructive hover:bg-destructive hover:text-destructive-foreground"
              onClick={() => setDeleteConvId(currentConv.id)}
            >
              <Trash2 className="h-3.5 w-3.5 mr-1" />
              删除
            </Button>
          )}
          {currentConv && currentAgent && (
            <Button
              variant="outline"
              size="sm"
              className="h-8 gap-1 border-violet-500/30 text-violet-600 dark:text-violet-400 hover:bg-violet-500/10"
              onClick={() => handleCreateTask()}
              title="从对话内容创建任务"
            >
              <CheckSquare className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">创建任务</span>
            </Button>
          )}
        </header>

        {/* 消息列表 */}
        <div className="flex-1 min-h-0">
          {groupMode ? (
            /* 群聊消息区 */
            <ScrollArea className="h-full">
              <div className="p-4 space-y-4">
                {groupMessages.length === 0 ? (
                  <div className="flex flex-col items-center justify-center h-full py-20 text-center">
                    <Users className="h-12 w-12 text-muted-foreground/30 mb-3" />
                    <p className="text-sm font-medium">多智能体群聊</p>
                    <p className="text-xs text-muted-foreground mt-1">从左侧选择智能体，输入消息后各智能体将依次回复</p>
                    {groupAgentIds.size > 0 && (
                      <p className="text-[10px] text-violet-600 dark:text-violet-400 mt-2">已选 {groupAgentIds.size} 个智能体</p>
                    )}
                  </div>
                ) : (
                  groupMessages.map((msg) => (
                    <div key={msg.id} className={cn('flex gap-2.5 stagger-in', msg.role === 'user' ? 'flex-row-reverse' : 'flex-row')}>
                      <Avatar className="h-7 w-7 shrink-0 shadow-sm">
                        {msg.role === 'user' ? (
                          <AvatarFallback className="bg-muted text-muted-foreground text-[10px]">你</AvatarFallback>
                        ) : (
                          <AvatarFallback className={cn('bg-gradient-to-br text-white text-[10px]', getAgentTypeInfo(msg.agentType || '').gradient)}>
                            <Bot className="h-3.5 w-3.5" />
                          </AvatarFallback>
                        )}
                      </Avatar>
                      <div className="max-w-[78%] space-y-1">
                        <div className="text-[10px] text-muted-foreground px-1">
                          {msg.role === 'user' ? '你' : msg.agentName}
                        </div>
                        <div className={cn(
                          'rounded-xl px-3 py-2 text-sm break-words',
                          msg.role === 'user'
                            ? 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white rounded-tr-sm whitespace-pre-wrap'
                            : 'bg-muted text-foreground rounded-tl-sm border border-border/50'
                        )}>
                          {msg.role === 'user' ? msg.content : <MessageContent content={msg.content} />}
                        </div>
                      </div>
                    </div>
                  ))
                )}
                {sending && (
                  <div className="flex gap-2.5">
                    <Avatar className="h-7 w-7 shrink-0"><AvatarFallback className="bg-muted"><Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" /></AvatarFallback></Avatar>
                    <div className="flex items-center gap-1 text-xs text-muted-foreground">
                      <span className="animate-pulse">智能体正在思考…</span>
                    </div>
                  </div>
                )}
                <div ref={messagesEndRef} />
              </div>
            </ScrollArea>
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
            <div className="space-y-3 p-4">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="flex gap-2">
                  <Skeleton className="h-7 w-7 rounded-full" />
                  <div className="space-y-1.5 flex-1">
                    <Skeleton className="h-3 w-20" />
                    <Skeleton className="h-12 w-full" />
                  </div>
                </div>
              ))}
            </div>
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
                {sending && <TypingIndicator agentName={currentAgent.name} agentType={currentAgent.type} />}
                <div ref={messagesEndRef} />
              </div>
            </ScrollArea>
          )}
        </div>

        {/* 底部输入区 */}
        {currentConv && (
          <footer className="border-t border-border p-3 bg-card/60">
            {/* 已上传文件展示 */}
            {uploadedFile && (
              <div className="mb-2 flex items-center gap-2 rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-2.5 py-1.5">
                <FileText className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="text-xs truncate flex-1">{uploadedFile.name}</span>
                <span className="text-[10px] text-muted-foreground">{(uploadedFile.size / 1024).toFixed(1)}KB</span>
                <button onClick={() => setUploadedFile(null)} className="text-muted-foreground hover:text-rose-500">
                  <X className="h-3 w-3" />
                </button>
              </div>
            )}
            {/* 快捷指令栏 */}
            <div className="mb-1.5 flex items-center gap-1 flex-wrap">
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
                  onClick={() => handleQuickCommand(cmd)}
                  disabled={sending}
                  className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/30 px-2 py-0.5 text-[10px] text-muted-foreground hover:bg-emerald-500/10 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors disabled:opacity-50"
                >
                  <Icon className="h-2.5 w-2.5" />
                  {label}
                </button>
              ))}
            </div>
            <div className="relative">
              {/* @ 提及选择器 */}
              {mentionQuery !== null && mentionCandidates.length > 0 && (
                <div className="absolute bottom-full left-0 right-0 mb-1 rounded-lg border border-border bg-popover shadow-lg overflow-hidden z-20 max-h-60 overflow-y-auto scrollbar-thin">
                  <div className="px-2 py-1 text-[10px] text-muted-foreground border-b border-border bg-muted/30">
                    @ 提及工作流或智能体（↑↓ 选择 · Enter 确认 · Esc 取消）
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
                placeholder={`向 ${currentAgent.name} 发送消息…  @提及工作流  /快捷指令  (Enter 发送)`}
                rows={2}
                disabled={sending}
                className="min-h-[56px] max-h-32 resize-none pr-28 text-sm"
              />
              <div className="absolute right-2 bottom-2 flex items-center gap-1">
                {/* 文件上传 */}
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
                  className="h-7 w-7 p-0 text-muted-foreground"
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
                  className={cn('h-7 w-7 p-0', webSearchEnabled ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground')}
                  onClick={() => setWebSearchEnabled(!webSearchEnabled)}
                  disabled={sending}
                  aria-label="联网检索"
                  title={webSearchEnabled ? '联网检索已开启' : '点击开启联网检索'}
                >
                  <Globe className="h-3.5 w-3.5" />
                </Button>
                {input && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 w-7 p-0 text-muted-foreground"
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
                  disabled={!input.trim() || sending || (groupMode && groupAgentIds.size === 0)}
                  className="h-7 bg-gradient-to-br from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white"
                >
                  <Send className="h-3.5 w-3.5 mr-1" />
                  发送
                </Button>
              </div>
            </div>
            <div className="mt-1.5 flex items-center justify-between text-[10px] text-muted-foreground">
              <span className="flex items-center gap-2">
                <span>Enter 发送 · Shift+Enter 换行</span>
                <span className="text-emerald-600 dark:text-emerald-400">· @工作流</span>
                <span className="text-cyan-600 dark:text-cyan-400">· /指令</span>
                <span className="text-violet-600 dark:text-violet-400">· 创建任务</span>
                <span className="text-amber-600 dark:text-amber-400">· 📎文件上传</span>
                {webSearchEnabled && <span className="text-violet-600 dark:text-violet-400">· 🌐联网检索</span>}
              </span>
              <span className="tabular-nums">{input.length} 字</span>
            </div>
          </footer>
        )}
      </section>

      {/* 删除会话确认 */}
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
          {isUser ? message.content : <MessageContent content={message.content} />}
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
    <div className="flex h-full items-center justify-center p-6">
      <div className="w-full max-w-md space-y-6 text-center">
        <div className="space-y-3">
          <div
            className={cn(
              'mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br text-white shadow-lg',
              info.gradient
            )}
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
                onClick={() => onPick(s)}
                className="group flex items-center gap-2 rounded-lg border border-border bg-card/50 p-2.5 text-left text-xs transition-all hover:border-emerald-500/40 hover:bg-emerald-500/5"
              >
                <Sparkles className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                <span className="flex-1">{s}</span>
                <ArrowRight className="h-3 w-3 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity" />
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
            onClick={() => onPick(s)}
            className="group rounded-lg border border-border bg-card/40 p-3 text-left text-xs transition-all hover:border-emerald-500/40 hover:bg-emerald-500/5"
          >
            <Sparkles className="h-3.5 w-3.5 text-emerald-500 mb-1.5" />
            <p className="leading-snug">{s}</p>
          </button>
        ))}
      </div>
    </div>
  )
}
