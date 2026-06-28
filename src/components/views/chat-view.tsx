'use client'

// 智能体对话视图：左侧会话列表 + 右侧聊天主区
// 子组件已拆分至 src/components/chat/ 目录

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useAppStore } from '@/lib/store'
import { getAgentTypeInfo } from '@/lib/agents'
import { AVAILABLE_MODELS } from '@/lib/models'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { ScrollArea } from '@/components/ui/scroll-area'
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from '@/components/ui/feedback'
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
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Plus,
  Trash2,
  Bot,
  Users,
  CheckSquare,
  Loader2,
  Settings,
  PanelLeft,
  FolderOpen,
  MessageSquare,
} from 'lucide-react'
import { Sheet, SheetContent } from '@/components/ui/sheet'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { AgentList } from '@/components/chat/agent-list'
import { ConversationList } from '@/components/chat/conversation-list'
import { ChatInput } from '@/components/chat/chat-input'
import {
  GroupMessageBubble,
  GroupTypingIndicator,
  EmptyGroupChat,
} from '@/components/chat/group-chat-parts'
import {
  MessageBubble,
  TypingIndicator,
  EmptyChat,
  EmptyMessages,
} from '@/components/chat/message-parts'
import { TYPE_ICON_MAP } from '@/components/chat/constants'
import type {
  Agent,
  Conversation,
  Message,
  GroupConversation,
  GroupMessage,
  Mentionable,
  MentionCandidate,
  UploadedFile,
} from '@/components/chat/types'

// ====================================================
// 工具调用增量更新：有 callId 且已存在时更新 result（工具结果阶段），否则追加（工具开始阶段）
// 用于实现 tool_call 的流式两阶段渲染：LLM 声明 → 占位（result: undefined）→ 执行 → 更新 result
// ====================================================
type ToolCallEntry = { tool: string; args: Record<string, unknown>; result?: unknown; callId?: string }
function upsertToolCall(
  calls: ToolCallEntry[],
  json: { tool: string; args: Record<string, unknown>; result?: unknown; callId?: string }
): ToolCallEntry[] {
  if (json.callId && calls.some((tc) => tc.callId === json.callId)) {
    return calls.map((tc) => (tc.callId === json.callId ? { ...tc, result: json.result } : tc))
  }
  return [...calls, { tool: json.tool, args: json.args, result: json.result, callId: json.callId }]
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
    setView,
  } = useAppStore()

  const [agents, setAgents] = useState<Agent[]>([])
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [currentConv, setCurrentConv] = useState<Conversation | null>(null)
  const [messages, setMessages] = useState<Message[]>([])

  const [loadingAgents, setLoadingAgents] = useState(true)
  const [loadingConvs, setLoadingConvs] = useState(false)
  const [loadingMsgs, setLoadingMsgs] = useState(false)
  const [sending, setSending] = useState(false)
  // 模型切换中（避免重复触发）
  const [switchingModel, setSwitchingModel] = useState(false)
  // 消息加载错误（用于 ErrorState 渲染）
  const [loadError, setLoadError] = useState<string | null>(null)
  const [loadGroupError, setLoadGroupError] = useState<string | null>(null)

  // 移动端抽屉：智能体列表 / 会话列表
  const isMobile = useIsMobile()
  const [mobileAgentOpen, setMobileAgentOpen] = useState(false)
  const [mobileConvOpen, setMobileConvOpen] = useState(false)

  const [input, setInput] = useState('')
  const [deleteConvId, setDeleteConvId] = useState<string | null>(null)
  const [mentionable, setMentionable] = useState<Mentionable>({ workflows: [], agents: [] })
  const [mentionQuery, setMentionQuery] = useState<string | null>(null)
  const [mentionIndex, setMentionIndex] = useState(0)
  const [deleting, setDeleting] = useState(false)

  // 文件上传 + 联网检索 + 快捷指令
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const [uploadedFile, setUploadedFile] = useState<UploadedFile | null>(null)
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
  const abortRef = useRef<AbortController | null>(null)

  // 当前选中的智能体（store 优先，否则取第一个）
  const currentAgent = useMemo(() => {
    if (selectedAgentId) {
      return agents.find((a) => a.id === selectedAgentId) ?? null
    }
    return agents[0] ?? null
  }, [agents, selectedAgentId])

  // 按服务商分组的自定义模型（用于对话内切换模型下拉框）
  const [customModels, setCustomModels] = useState<Array<{ id: string; name: string; providerName: string }>>([])
  useEffect(() => {
    api<{ models: Array<{ id: string; name: string; providerName: string }> }>('/api/providers/custom/models')
      .then((d) => setCustomModels(d.models || []))
      .catch(() => {})
  }, [])
  const modelsByProvider = useMemo(() => {
    const map = new Map<string, { label: string; models: Array<{ id: string; name: string }> }>()
    for (const m of customModels) {
      const key = m.providerName
      if (!map.has(key)) map.set(key, { label: key, models: [] })
      map.get(key)!.models.push({ id: m.id, name: m.name })
    }
    return Array.from(map.entries()).map(([key, val]) => ({ key, ...val }))
  }, [customModels])

  // 加载智能体列表
  useEffect(() => {
    setLoadingAgents(true)
    api<{ agents: Agent[] }>('/api/agents')
      .then((res) => setAgents(res.agents))
      .catch((e) => toast.error('加载智能体失败', { description: (e as Error).message }))
      .finally(() => setLoadingAgents(false))
    // 加载可 @ 提及的工作流+智能体
    api<Mentionable>('/api/conversations/mentionable')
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
    // 切换智能体时：终止前一个智能体正在进行的流式请求，避免状态串台
    // （否则 A 的请求仍在后台跑、sending=true，导致 B 界面被守卫拦住且显示 TypingIndicator 气泡）
    if (abortRef.current) {
      abortRef.current.abort()
      abortRef.current = null
    }
    setSending(false)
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
    // 切换会话时：终止正在进行的流式请求，避免新会话被旧请求的 sending 状态卡住
    if (abortRef.current) {
      abortRef.current.abort()
      abortRef.current = null
    }
    setSending(false)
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
      // 流式期间用瞬时滚动，避免 smooth 动画被打断导致"一弹一弹"
      const behavior = sending ? 'auto' : 'smooth'
      messagesEndRef.current.scrollIntoView({ behavior, block: 'end' })
    }
  }, [messages, groupMessages, sending])

  // 新建会话
  const handleNewConversation = async (): Promise<string | null> => {
    if (!currentAgent) return null
    try {
      const res = await api<{ conversation: Conversation }>('/api/conversations', {
        method: 'POST',
        body: JSON.stringify({ agentId: currentAgent.id }),
      })
      setConversations((prev) => [res.conversation, ...prev])
      setSelectedConversationId(res.conversation.id)
      toast.success('已新建会话')
      return res.conversation.id
    } catch (e) {
      toast.error('新建会话失败', { description: (e as Error).message })
      return null
    }
  }

  // 切换智能体
  const handleAgentChange = (agentId: string) => {
    setSelectedAgentId(agentId)
    setMobileAgentOpen(false)
  }

  // 在对话中切换当前智能体的模型（后续消息使用新模型）
  const handleModelChange = async (modelId: string) => {
    if (!currentAgent || switchingModel) return
    // 没变化时不发请求
    if (currentAgent.model === modelId) return
    setSwitchingModel(true)
    try {
      await api(`/api/agents/${currentAgent.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ model: modelId }),
      })
      // 同步更新本地 agents 状态，currentAgent 由 useMemo 自动派生
      setAgents((prev) =>
        prev.map((a) => (a.id === currentAgent.id ? { ...a, model: modelId } : a))
      )
      const displayName = modelId.startsWith('custom:') ? modelId.split(':').pop() : modelId
      toast.success(`模型已切换为 ${displayName}`)
    } catch (e) {
      toast.error('切换模型失败', { description: (e as Error).message })
    } finally {
      setSwitchingModel(false)
    }
  }

  // 发送消息
  const handleSend = async (overrideContent?: string, overrideConvId?: string) => {
    let content = (overrideContent ?? input).trim()
    const conv = overrideConvId
      ? conversations.find((c) => c.id === overrideConvId)
      : currentConv
    if (!content || !conv || sending) return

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
      abortRef.current = new AbortController()
      const res = await fetch(`/api/conversations/${conv.id}/messages/stream`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ content }),
        signal: abortRef.current.signal,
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
            } else if (json.type === 'tool_call') {
              // 工具调用：增量更新（有 callId 时关联开始/结果两个阶段）
              setMessages((prev) => prev.map((m) =>
                m.id === assistantId
                  ? { ...m, toolCalls: upsertToolCall(m.toolCalls || [], json) }
                  : m
              ))
            } else if (json.type === 'done') {
              // 完成：标记为非流式，更新 tokens 和截断标记
              setMessages((prev) => prev.map((m) =>
                m.id === assistantId ? { ...m, isStreaming: false, tokens: json.tokens, truncated: json.truncated } : m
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

      // 兜底：确保所有消息的 isStreaming 状态被重置
      setMessages(prev => prev.map(m => m.isStreaming ? { ...m, isStreaming: false } : m))

      // while 循环结束后，flush 残留 buffer（最后未以 \n\n 结尾的事件）
      if (buffer.trim()) {
        for (const line of buffer.split('\n')) {
          if (!line.startsWith('data: ')) continue
          try {
            const json = JSON.parse(line.slice(6))
            if (json.type === 'thinking') {
              setMessages((prev) => prev.map((m) =>
                m.id === assistantId ? { ...m, thinking: (m.thinking || '') + json.content } : m
              ))
            } else if (json.type === 'token') {
              setMessages((prev) => prev.map((m) =>
                m.id === assistantId ? { ...m, content: m.content + json.content } : m
              ))
            } else if (json.type === 'tool_call') {
              setMessages((prev) => prev.map((m) =>
                m.id === assistantId
                  ? { ...m, toolCalls: upsertToolCall(m.toolCalls || [], json) }
                  : m
              ))
            } else if (json.type === 'done') {
              setMessages((prev) => prev.map((m) =>
                m.id === assistantId ? { ...m, isStreaming: false, tokens: json.tokens, truncated: json.truncated } : m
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
      if (e instanceof Error && e.name === 'AbortError') {
        // 用户主动终止，保留已生成的部分内容，仅重置流式状态
        setMessages(prev => prev.map(m => m.isStreaming ? { ...m, isStreaming: false } : m))
        return  // 不走错误处理
      }
      // 移除乐观消息
      setMessages((prev) => prev.filter((m) => m.id !== optimisticUser.id && m.id !== optimisticAssistant.id))
      toast.error('发送失败', { description: (e as Error).message })
    } finally {
      abortRef.current = null
      setSending(false)
    }
  }

  // onResend 稳定化（系统之美·松耦合）：
  // 用 ref 包裹 handleSend，让 handleResendMessage 只依赖 currentConv?.id，
  // 流式期间 handleSend 内部 state（input/uploadedFile 等）变化不会导致
  // handleResendMessage 引用变化，从而 MessageBubble 的 React.memo 完全生效。
  const handleSendRef = useRef(handleSend)
  handleSendRef.current = handleSend
  const handleResendMessage = useCallback((message: Message) => {
    if (message.role === 'user' && currentConv?.id) {
      handleSendRef.current(message.content, currentConv.id)
    }
  }, [currentConv?.id])

  // 计算 @ 提及候选列表
  // 单聊模式：工作流 + 全部智能体
  // 群聊模式：仅当前群聊中的智能体（支持智能体之间 @ 对话）
  const mentionCandidates = useMemo<MentionCandidate[]>(() => {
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
      // 处理 /做梦 快捷指令：触发后端做梦流程
      if (res.triggerDream && currentAgent?.id) {
        toast.info('正在做梦…')
        try {
          const dreamRes = await fetch(`/api/agents/${currentAgent.id}/dreams`, { method: 'POST' })
          if (dreamRes.ok) {
            const dreamData = await dreamRes.json()
            toast.success(
              `做梦完成：强化 ${dreamData.consolidated || 0} 条，遗忘 ${dreamData.forgotten || 0} 条，新增 ${dreamData.newMemories || 0} 条`
            )
          } else {
            toast.error('做梦失败')
          }
        } catch {
          toast.error('做梦请求失败')
        }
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

  // 群聊发送消息（SSE 流式版本）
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

    // 当前流式占位消息的 id（每个 agent_start 会创建一个新的占位）
    let currentAgentMsgId: string | null = null
    let totalAgents = 0
    let successAgents = 0
    // ref 用于在闭包中读取最新的 groupMessages（避免闭包陈旧导致按 agentId 定位失败）
    let groupMessagesRef: GroupMessage[] = []
    setGroupMessages((prev) => {
      groupMessagesRef = prev
      return prev
    })

    /**
     * 按 agentId 定位当前正在 streaming 的占位消息 ID
     * 优先级：json.agentId → currentAgentMsgId（兜底时序）
     * 这样即使 agent_start 未到达或时序错乱，token 也能正确路由到对应 agent 的气泡
     */
    const resolveTargetMsgId = (jsonAgentId: string | undefined): string | null => {
      if (jsonAgentId !== undefined && jsonAgentId !== '') {
        // 显式按 agentId 定位（同一 agent 只允许一个正在 streaming 的占位）
        const target = groupMessagesRef.find(
          (m) => m.agentId === jsonAgentId && m.isStreaming
        )
        if (target) return target.id
      }
      // 兜底：使用时序变量（向后兼容旧后端）
      return currentAgentMsgId
    }

    try {
      // 使用流式接口（SSE）
      const res = await fetch(`/api/group-chat/${selectedGroupConvId}/messages/stream`, {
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

      // 同步 groupMessages 到 ref 的辅助函数（每次 setGroupMessages 后调用）
      const syncRef = () => setGroupMessages((prev) => { groupMessagesRef = prev; return prev })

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
            if (json.type === 'agent_start') {
              // 创建新的流式占位消息
              currentAgentMsgId = `tmp-g-agent-${json.agentId}-${Date.now()}`
              const placeholder: GroupMessage = {
                id: currentAgentMsgId,
                groupConversationId: selectedGroupConvId,
                role: 'assistant',
                content: '',
                thinking: '',
                agentId: json.agentId,
                agentName: json.agentName,
                tokens: 0,
                createdAt: new Date().toISOString(),
                isStreaming: true,
              }
              setGroupMessages((prev) => {
                const next = [...prev, placeholder]
                groupMessagesRef = next
                return next
              })
            } else if (json.type === 'thinking') {
              // 追加思考内容到当前流式消息（优先按 agentId 定位）
              const targetId = resolveTargetMsgId(json.agentId)
              if (targetId) {
                setGroupMessages((prev) => {
                  const next = prev.map((m) =>
                    m.id === targetId ? { ...m, thinking: (m.thinking || '') + json.content } : m
                  )
                  groupMessagesRef = next
                  return next
                })
              }
            } else if (json.type === 'token') {
              // 追加回复内容到当前流式消息（优先按 agentId 定位）
              const targetId = resolveTargetMsgId(json.agentId)
              if (targetId) {
                setGroupMessages((prev) => {
                  const next = prev.map((m) =>
                    m.id === targetId ? { ...m, content: m.content + json.content } : m
                  )
                  groupMessagesRef = next
                  return next
                })
              }
            } else if (json.type === 'tool_call') {
              // 工具调用：增量更新（有 callId 时关联开始/结果两个阶段）
              const targetId = resolveTargetMsgId(json.agentId)
              if (targetId) {
                setGroupMessages((prev) => {
                  const next = prev.map((m) =>
                    m.id === targetId
                      ? { ...m, toolCalls: upsertToolCall(m.toolCalls || [], json) }
                      : m
                  )
                  groupMessagesRef = next
                  return next
                })
              }
            } else if (json.type === 'agent_done') {
              // 单个智能体回复完成：标记为非流式，更新 tokens
              const targetId = resolveTargetMsgId(json.agentId)
              if (targetId) {
                setGroupMessages((prev) => {
                  const next = prev.map((m) =>
                    m.id === targetId ? { ...m, isStreaming: false, tokens: json.tokens ?? 0 } : m
                  )
                  groupMessagesRef = next
                  return next
                })
              }
              if (currentAgentMsgId === targetId) currentAgentMsgId = null
            } else if (json.type === 'done') {
              // 全部完成
              totalAgents = json.totalAgents ?? 0
              successAgents = json.successAgents ?? 0
            } else if (json.type === 'error') {
              // 错误：标记当前流式消息为完成并显示错误
              const targetId = resolveTargetMsgId(json.agentId)
              if (targetId) {
                setGroupMessages((prev) => {
                  const next = prev.map((m) =>
                    m.id === targetId
                      ? { ...m, content: m.content || `抱歉，出错了：${json.message}`, isStreaming: false }
                      : m
                  )
                  groupMessagesRef = next
                  return next
                })
                if (currentAgentMsgId === targetId) currentAgentMsgId = null
              }
              toast.error('群聊回复失败', { description: json.message })
            }
          } catch {}
        }
      }

      // while 循环结束后，flush 残留 buffer（最后未以 \n\n 结尾的事件）
      if (buffer.trim()) {
        for (const line of buffer.split('\n')) {
          if (!line.startsWith('data: ')) continue
          try {
            const json = JSON.parse(line.slice(6))
            if (json.type === 'thinking') {
              const targetId = resolveTargetMsgId(json.agentId)
              if (targetId) {
                setGroupMessages((prev) => prev.map((m) =>
                  m.id === targetId ? { ...m, thinking: (m.thinking || '') + json.content } : m
                ))
                syncRef()
              }
            } else if (json.type === 'token') {
              const targetId = resolveTargetMsgId(json.agentId)
              if (targetId) {
                setGroupMessages((prev) => prev.map((m) =>
                  m.id === targetId ? { ...m, content: m.content + json.content } : m
                ))
                syncRef()
              }
            } else if (json.type === 'tool_call') {
              const targetId = resolveTargetMsgId(json.agentId)
              if (targetId) {
                setGroupMessages((prev) => prev.map((m) =>
                  m.id === targetId
                    ? { ...m, toolCalls: upsertToolCall(m.toolCalls || [], json) }
                    : m
                ))
                syncRef()
              }
            } else if (json.type === 'agent_done') {
              const targetId = resolveTargetMsgId(json.agentId)
              if (targetId) {
                setGroupMessages((prev) => prev.map((m) =>
                  m.id === targetId ? { ...m, isStreaming: false, tokens: json.tokens ?? 0 } : m
                ))
                syncRef()
                if (currentAgentMsgId === targetId) currentAgentMsgId = null
              }
            } else if (json.type === 'done') {
              totalAgents = json.totalAgents ?? 0
              successAgents = json.successAgents ?? 0
            }
          } catch {}
        }
      }

      // 刷新会话列表（最新消息预览 / 时间会变化）
      loadGroupConversations()
      if (currentGroupConv) {
        setCurrentGroupConv({ ...currentGroupConv, updatedAt: new Date().toISOString() })
      }
      if (successAgents < totalAgents && totalAgents > 0) {
        toast.warning(`部分智能体回复失败（${successAgents}/${totalAgents}）`)
      }
    } catch (e) {
      // 移除残留的流式占位消息
      if (currentAgentMsgId) {
        setGroupMessages((prev) => prev.filter((m) => m.id !== currentAgentMsgId))
      }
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
      <div className="flex h-[calc(100vh-9rem)] gap-3">
        <Skeleton className="hidden xl:block w-[15rem] shrink-0 rounded-xl" />
        <Skeleton className="hidden lg:block w-[16rem] shrink-0 rounded-xl" />
        <Skeleton className="flex-1 rounded-xl" />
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

  return (
    <div className="flex h-[calc(100vh-9rem)] gap-3">
      {/* ============ 左栏：智能体/群聊列表（xl+ 桌面端） ============ */}
      <div className="hidden xl:flex w-[15rem] shrink-0 flex-col">
        <AgentList
          agents={agents}
          currentAgentId={currentAgent.id}
          onAgentChange={handleAgentChange}
          groupMode={groupMode}
          onModeChange={setGroupMode}
          groupConversations={groupConversations}
          loadingGroupConvs={loadingGroupConvs}
          selectedGroupConvId={selectedGroupConvId}
          onSelectGroupConversation={(id) => setSelectedGroupConvId(id)}
          onDeleteGroupConversation={setDeleteGroupConvId}
          onManageGroup={handleOpenManageGroup}
          onCreateGroup={() => setShowCreateGroup(true)}
          onCreateAgent={() => setView('agents')}
        />
      </div>

      {/* ============ 中栏：会话列表（lg+ 桌面端，群聊模式隐藏） ============ */}
      {!groupMode && (
        <div className="hidden lg:flex w-[16rem] shrink-0 flex-col">
          <ConversationList
            conversations={conversations}
            selectedId={selectedConversationId}
            onSelect={(id) => {
              setSelectedConversationId(id)
              setMobileConvOpen(false)
            }}
            onDelete={setDeleteConvId}
            onNew={handleNewConversation}
            loading={loadingConvs}
            currentAgent={currentAgent}
          />
        </div>
      )}

      {/* ============ 右栏：对话区 ============ */}
      <section className="flex-1 flex flex-col rounded-xl border border-border bg-card/30 overflow-hidden min-w-0">
        {/* 顶部：会话标题 + 智能体信息 */}
        <header className="flex items-center justify-between gap-2 sm:gap-3 border-b border-border px-3 sm:px-4 py-3 bg-card/60">
          {/* 移动端：切换智能体/群聊抽屉（xl 以下可见） */}
          <Button
            variant="outline"
            size="icon"
            className="xl:hidden h-8 w-8 shrink-0 focus-visible:ring-2 focus-visible:ring-emerald-500/40"
            onClick={() => setMobileAgentOpen(true)}
            aria-label="打开智能体列表"
          >
            <PanelLeft className="h-4 w-4" />
          </Button>
          {/* 移动端：切换会话抽屉（lg 以下可见，仅单聊模式） */}
          {!groupMode && (
            <Button
              variant="outline"
              size="icon"
              className="lg:hidden h-8 w-8 shrink-0 focus-visible:ring-2 focus-visible:ring-emerald-500/40"
              onClick={() => setMobileConvOpen(true)}
              aria-label="打开会话列表"
            >
              <MessageSquare className="h-4 w-4" />
            </Button>
          )}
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
                {/* 对话内切换模型：选择后立即 PATCH 更新 agent.model，后续消息生效 */}
                <Select
                  value={currentAgent.model || ''}
                  onValueChange={handleModelChange}
                  disabled={switchingModel || sending}
                >
                  <SelectTrigger
                    size="sm"
                    className="h-8 w-[150px] gap-1 border-emerald-500/30 text-[11px] text-emerald-600 hover:bg-emerald-500/10 dark:text-emerald-400 focus-visible:ring-emerald-500/40"
                    aria-label="切换模型"
                  >
                    <SelectValue placeholder="选择模型" />
                  </SelectTrigger>
                  <SelectContent>
                    {modelsByProvider.map((group) => (
                      <SelectGroup key={group.key}>
                        <SelectLabel className="text-[10px]">{group.label}</SelectLabel>
                        {group.models.map((m) => (
                          <SelectItem key={m.id} value={m.id} className="text-xs">
                            {m.name}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    ))}
                  </SelectContent>
                </Select>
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
                {currentAgent && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 gap-1 border-amber-500/30 text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 focus-visible:ring-2 focus-visible:ring-amber-500/40"
                    onClick={() => useAppStore.getState().setView('workspace')}
                    title="查看智能体工作空间"
                    aria-label="查看智能体工作空间"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">工作空间</span>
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
                        发送消息并使用 @智能体名 指定回复者，被 @ 的智能体会回复你。未被 @ 的智能体不会响应。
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
                  {sending && !groupMessages.some((m) => m.isStreaming) && (
                    <GroupTypingIndicator agents={currentGroupConv.agents} />
                  )}
                  <div ref={messagesEndRef} />
                </div>
              </ScrollArea>
            )
          ) : !currentConv ? (
            <EmptyChat
              agentName={currentAgent.name}
              agentType={currentAgent.type}
              onPick={async (text) => {
                // 没有会话时，先新建再发送；直接用返回的会话 ID 发送，避免依赖状态更新
                const convId = await handleNewConversation()
                if (convId) {
                  handleSend(text, convId)
                }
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
                    <MessageBubble key={msg.id} message={msg} agentName={currentAgent.name} agentType={currentAgent.type} onResend={msg.role === 'user' ? handleResendMessage : undefined} />
                  ))
                )}
                {sending && !messages.some((m) => m.isStreaming) && <TypingIndicator agentName={currentAgent.name} agentType={currentAgent.type} />}
                <div ref={messagesEndRef} />
              </div>
            </ScrollArea>
          )}
        </div>

        {/* 底部输入区 */}
        {(currentConv || (groupMode && currentGroupConv)) && (
          <ChatInput
            groupMode={groupMode}
            sending={sending}
            input={input}
            onInputChange={handleInputChange}
            onKeyDown={handleKeyDown}
            onClearInput={handleClearInput}
            onSend={() => (groupMode ? handleGroupSend() : handleSend())}
            onStop={() => {
              abortRef.current?.abort()
            }}
            textareaRef={textareaRef}
            fileInputRef={fileInputRef}
            mentionQuery={mentionQuery}
            mentionCandidates={mentionCandidates}
            mentionIndex={mentionIndex}
            onInsertMention={insertMention}
            uploadedFile={uploadedFile}
            onFileUpload={handleFileUpload}
            onClearUploadedFile={() => setUploadedFile(null)}
            webSearchEnabled={webSearchEnabled}
            onToggleWebSearch={() => setWebSearchEnabled(!webSearchEnabled)}
            onQuickCommand={handleQuickCommand}
            currentAgent={currentAgent}
            currentGroupConv={currentGroupConv}
          />
        )}
      </section>

      {/* ============ 移动端抽屉：智能体/群聊列表 ============ */}
      <Sheet open={isMobile && mobileAgentOpen} onOpenChange={setMobileAgentOpen}>
        <SheetContent side="left" className="w-[85%] max-w-xs p-0 flex flex-col">
          <AgentList
            agents={agents}
            currentAgentId={currentAgent.id}
            onAgentChange={handleAgentChange}
            groupMode={groupMode}
            onModeChange={setGroupMode}
            groupConversations={groupConversations}
            loadingGroupConvs={loadingGroupConvs}
            selectedGroupConvId={selectedGroupConvId}
            onSelectGroupConversation={(id) => {
              setSelectedGroupConvId(id)
              setMobileAgentOpen(false)
            }}
            onDeleteGroupConversation={setDeleteGroupConvId}
            onManageGroup={(conv) => {
              setMobileAgentOpen(false)
              handleOpenManageGroup(conv)
            }}
            onCreateGroup={() => {
              setMobileAgentOpen(false)
              setShowCreateGroup(true)
            }}
            onCreateAgent={() => {
              setMobileAgentOpen(false)
              setView('agents')
            }}
          />
        </SheetContent>
      </Sheet>

      {/* ============ 移动端抽屉：会话列表（仅单聊模式） ============ */}
      {!groupMode && (
        <Sheet open={isMobile && mobileConvOpen} onOpenChange={setMobileConvOpen}>
          <SheetContent side="left" className="w-[85%] max-w-xs p-0 flex flex-col">
            <ConversationList
              conversations={conversations}
              selectedId={selectedConversationId}
              onSelect={(id) => {
                setSelectedConversationId(id)
                setMobileConvOpen(false)
              }}
              onDelete={setDeleteConvId}
              onNew={handleNewConversation}
              loading={loadingConvs}
              currentAgent={currentAgent}
            />
          </SheetContent>
        </Sheet>
      )}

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
