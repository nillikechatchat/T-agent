'use client'

// 智能体对话视图：左侧会话列表 + 右侧聊天主区
// 子组件已拆分至 src/components/chat/ 目录

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { consumeSse, parseSseJson } from '@/lib/sse-client'
import { useAppStore } from '@/lib/store'
import { getAgentTypeInfo } from '@/lib/agents'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from '@/components/ui/feedback'
import { useIsMobile } from '@/hooks/use-mobile'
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
  Users,
  CheckSquare,
  PanelLeft,
  FolderOpen,
  MessageSquare,
  Settings,
  MoreHorizontal,
  PanelRightClose,
  PanelRightOpen,
  Sparkles,
  Trash2,
} from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ChatAgentRail } from '@/components/chat/chat-agent-rail'
import { ChatSidebar } from '@/components/chat/chat-sidebar'
import { PersonalDock } from '@/components/chat/personal-dock'
import {
  CHAT_DOCK_MAX,
  CHAT_DOCK_MIN,
  CHAT_SIDEBAR_MAX,
  CHAT_SIDEBAR_MIN,
  usePanelResize,
} from '@/components/chat/panel-resize'
import { MessageList } from '@/components/chat/message-list'
import { InputArea } from '@/components/chat/input-area'
import { ChatDialogs } from '@/components/chat/chat-dialogs'
import { TYPE_ICON_MAP } from '@/components/chat/constants'
import {
  DEFAULT_CHAT_EXECUTION_PREFERENCES,
  isChatAuthorizationMode,
  parseChatExecutionPolicy,
  type ChatAuthorizationMode,
  type ChatExecutionPreferences,
} from '@/lib/chat-execution-policy'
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
interface ChatStreamEvent {
  type?: string
  content?: string
  tool?: string
  args?: Record<string, unknown>
  callId?: string
  result?: unknown
  tokens?: number
  truncated?: boolean
  message?: string
  retryable?: boolean
  retryAfter?: number
  attempt?: number
  maxAttempts?: number
  providerName?: string
  modelId?: string
  reason?: string
}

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
    pendingChatPrompt,
    setPendingChatPrompt,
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
  const [personalDockOpen, setPersonalDockOpen] = useState(false)
  const [chatSidebarOpen, setChatSidebarOpen] = useState(false)
  const sidebarResize = usePanelResize({
    storageKey: 'chat.sidebarWidth',
    min: CHAT_SIDEBAR_MIN,
    max: CHAT_SIDEBAR_MAX,
    defaultWidth: 272,
    direction: 'left',
  })
  const dockResize = usePanelResize({
    storageKey: 'chat.dockWidth',
    min: CHAT_DOCK_MIN,
    max: CHAT_DOCK_MAX,
    defaultWidth: 340,
    direction: 'right',
  })

  const [input, setInput] = useState('')
  const [executionPolicy, setExecutionPolicy] = useState<ChatExecutionPreferences>({
    authorization: DEFAULT_CHAT_EXECUTION_PREFERENCES.authorization,
    toolRounds: { ...DEFAULT_CHAT_EXECUTION_PREFERENCES.toolRounds },
  })
  const [agentDefaultAuthorization, setAgentDefaultAuthorization] =
    useState<ChatAuthorizationMode>(
      DEFAULT_CHAT_EXECUTION_PREFERENCES.authorization
    )
  const [deleteConvId, setDeleteConvId] = useState<string | null>(null)
  const [mentionable, setMentionable] = useState<Mentionable>({ workflows: [], agents: [] })
  const [mentionQuery, setMentionQuery] = useState<string | null>(null)
  const [mentionIndex, setMentionIndex] = useState(0)
  const [deleting, setDeleting] = useState(false)

  // 文件上传 + 联网检索 + 快捷指令
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const [uploadedFile, setUploadedFile] = useState<UploadedFile | null>(null)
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

  const abortRef = useRef<AbortController | null>(null)
  const skipNextConversationLoadRef = useRef<string | null>(null)

  // 当前选中的智能体（store 优先，否则取第一个）
  const currentAgent = useMemo(() => {
    if (selectedAgentId) {
      return agents.find((a) => a.id === selectedAgentId) ?? null
    }
    return agents[0] ?? null
  }, [agents, selectedAgentId])

  useEffect(() => {
    if (!currentAgent || currentAgent.type !== 'personal') {
      setPersonalDockOpen(false)
    }
  }, [currentAgent?.id, currentAgent?.type])

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPersonalDockOpen(false)
        return
      }
      if (
        (event.metaKey || event.ctrlKey) &&
        event.key.toLowerCase() === 'j' &&
        currentAgent?.type === 'personal'
      ) {
        event.preventDefault()
        setPersonalDockOpen((open) => !open)
      }
    }
    window.addEventListener('keydown', handleShortcut)
    return () => window.removeEventListener('keydown', handleShortcut)
  }, [currentAgent?.type])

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
    setExecutionPolicy({
      authorization: DEFAULT_CHAT_EXECUTION_PREFERENCES.authorization,
      toolRounds: { ...DEFAULT_CHAT_EXECUTION_PREFERENCES.toolRounds },
    })
    setAgentDefaultAuthorization(DEFAULT_CHAT_EXECUTION_PREFERENCES.authorization)
    let cancelled = false
    if (currentAgent) {
      loadConversations(currentAgent.id)
      api<{ mode: string }>(`/api/agents/${currentAgent.id}/collab-mode`)
        .then((res) => {
          if (!cancelled && isChatAuthorizationMode(res.mode)) {
            setAgentDefaultAuthorization(res.mode)
          }
        })
        .catch(() => {})
    } else {
      setConversations([])
    }
    // 切换智能体时清空当前会话
    setSelectedConversationId(null)
    setCurrentConv(null)
    setMessages([])
    return () => {
      cancelled = true
    }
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
      if (skipNextConversationLoadRef.current === selectedConversationId) {
        skipNextConversationLoadRef.current = null
      } else {
        loadConversation(selectedConversationId)
      }
    } else {
      setCurrentConv(null)
      setMessages([])
    }
  }, [selectedConversationId, loadConversation])

  // 恢复当前会话的执行策略；没有保存记录时继承智能体的默认授权级别。
  useEffect(() => {
    let restoredAuthorization: ChatAuthorizationMode | null = null
    if (currentConv?.id) {
      try {
        const raw = window.localStorage.getItem(`tagent:chat-policy:${currentConv.id}`)
        if (raw) {
          const parsed = parseChatExecutionPolicy(JSON.parse(raw))
          if (parsed.ok && parsed.policy.authorization) {
            restoredAuthorization = parsed.policy.authorization
            setExecutionPolicy({
              authorization: parsed.policy.authorization,
              toolRounds: parsed.policy.toolRounds,
            })
          }
        }
      } catch {
        // 本地缓存损坏时回退到智能体默认策略
      }
    }
    if (!restoredAuthorization) {
      setExecutionPolicy({
        authorization: agentDefaultAuthorization,
        toolRounds: { ...DEFAULT_CHAT_EXECUTION_PREFERENCES.toolRounds },
      })
    }
  }, [currentConv?.id, agentDefaultAuthorization])

  const handleExecutionPolicyChange = (next: ChatExecutionPreferences) => {
    setExecutionPolicy(next)
    if (currentConv?.id) {
      try {
        window.localStorage.setItem(
          `tagent:chat-policy:${currentConv.id}`,
          JSON.stringify(next)
        )
      } catch {
        // 本地存储不可用时仅保留当前页面状态
      }
    }
  }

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
  const handleSend = async (overrideContent?: string, overrideConvId?: string, attempt = 0) => {
    let content = (overrideContent ?? input).trim()
    const convId = overrideConvId ?? currentConv?.id
    if (!content || !convId || sending) return

    // 追加上传文件内容
    if (uploadedFile) {
      content = `${content}\n\n📎 附件：${uploadedFile.name}\n${uploadedFile.content ? `\n文件内容：\n${uploadedFile.content.slice(0, 10000)}` : ''}`
      setUploadedFile(null)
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
    const isResume = content === '继续'
    setMessages((prev) => isResume
      ? [...prev, optimisticAssistant]
      : [...prev, optimisticUser, optimisticAssistant]
    )
    setInput('')
    setSending(true)

    try {
      // 使用流式接口（SSE）
      abortRef.current = new AbortController()
      const res = await fetch(`/api/conversations/${convId}/messages/stream`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ content, executionPolicy }),
        signal: abortRef.current.signal,
      })

      if (!res.ok) {
        const errorBody = await res.json().catch(() => null) as {
          error?: string
          retryAfter?: number
        } | null
        const retryAfterSeconds = Number(res.headers.get('Retry-After')) || Number(errorBody?.retryAfter) || 0
        // 429 限流：短等待内自动重试（最多 2 次），保留占位消息并展示倒计时。
        if (res.status === 429 && attempt < 2 && retryAfterSeconds > 0 && retryAfterSeconds <= 30) {
          setMessages((prev) => prev.map((m) =>
            m.id === optimisticAssistant.id
              ? { ...m, content: `⏳ 请求过于频繁，${retryAfterSeconds} 秒后自动重试…`, isStreaming: true }
              : m
          ))
          toast.info('触发限流，等待后自动重试', { description: `${retryAfterSeconds} 秒后重试（第 ${attempt + 1} 次）` })
          const retryContent = content
          const retryConversationId = convId
          setTimeout(() => {
            setMessages((prev) => prev.filter((m) => m.id !== optimisticUser.id && m.id !== optimisticAssistant.id))
            void handleSendRef.current?.(retryContent, retryConversationId, attempt + 1)
          }, retryAfterSeconds * 1000)
          return
        }
        throw new Error(errorBody?.error || `HTTP ${res.status}`)
      }

      const assistantId = optimisticAssistant.id

      const applyStreamEvent = (json: ChatStreamEvent) => {
        if (json.type === 'thinking') {
          setMessages((prev) => prev.map((m) =>
            m.id === assistantId
              ? { ...m, thinking: (m.thinking || '') + (json.content || '') }
              : m
          ))
        } else if (json.type === 'token') {
          setMessages((prev) => prev.map((m) =>
            m.id === assistantId
              ? { ...m, content: m.content + (json.content || '') }
              : m
          ))
        } else if (json.type === 'tool_call' || json.type === 'hitl_approval_required') {
          const toolCall = {
            tool: json.tool || '',
            args: json.args || {},
            result: json.result,
            callId: json.callId,
          }
          setMessages((prev) => prev.map((m) =>
            m.id === assistantId
              ? { ...m, toolCalls: upsertToolCall(m.toolCalls || [], toolCall) }
              : m
          ))
        } else if (json.type === 'retry') {
          const prefix = json.attempt && json.maxAttempts ? `（${json.attempt}/${json.maxAttempts}）` : ''
          toast.info('智能路由重试中', { description: `${json.content || json.message || '正在重试'}${prefix}` })
        } else if (json.type === 'done') {
          setMessages((prev) => prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  isStreaming: false,
                  tokens: json.tokens ?? m.tokens,
                  truncated: json.truncated,
                }
              : m
          ))
        } else if (json.type === 'error') {
          const message = json.message || '未知错误'
          const waitSeconds = Number(json.retryAfter) || (json.retryable ? 3 : 0)
          if (json.retryable && waitSeconds > 0 && waitSeconds <= 30 && attempt < 2) {
            setMessages((prev) => prev.map((m) =>
              m.id === assistantId
                ? { ...m, content: `⏳ ${message}，${waitSeconds} 秒后自动继续…`, isStreaming: true }
                : m
            ))
            toast.info('模型服务受限，等待后自动继续', { description: `${waitSeconds} 秒后恢复执行` })
            setTimeout(() => {
              void handleSendRef.current?.('继续', convId, attempt + 1)
            }, waitSeconds * 1000)
            return
          }
          setMessages((prev) => prev.map((m) =>
            m.id === assistantId
              ? { ...m, content: `抱歉，出错了：${message}`, isStreaming: false }
              : m
          ))
          toast.error('回复失败', { description: message })
        }
      }

      await consumeSse(res, (data) => {
        const event = parseSseJson<ChatStreamEvent>(data)
        if (event) applyStreamEvent(event)
      })

      // 兜底：确保所有消息的 isStreaming 状态被重置
      setMessages(prev => prev.map(m => m.isStreaming ? { ...m, isStreaming: false } : m))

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
  useEffect(() => {
    handleSendRef.current = handleSend
  }, [handleSend])
  const handleResendMessage = useCallback((message: Message) => {
    if (message.role === 'user' && currentConv?.id) {
      handleSendRef.current(message.content, currentConv.id)
    }
  }, [currentConv])
  const handleRegenerateMessage = useCallback((message: Message) => {
    if (!currentConv?.id) return
    // 截断消息直接续写；其余情况重发最近一条用户消息
    if (message.truncated) {
      void handleSendRef.current('继续', currentConv.id)
      return
    }
    const index = messages.findIndex((item) => item.id === message.id)
    for (let i = index - 1; i >= 0; i--) {
      if (messages[i].role === 'user') {
        void handleSendRef.current(messages[i].content, currentConv.id)
        return
      }
    }
  }, [currentConv, messages])

  // 从 Personal Agent 等视图携带一次提示词跳转过来：自动新建会话并立即执行。
  const pendingPromptStartedRef = useRef(false)
  useEffect(() => {
    if (!pendingChatPrompt || pendingPromptStartedRef.current) return
    if (!currentAgent || sending) return
    pendingPromptStartedRef.current = true
    const prompt = pendingChatPrompt
    setPendingChatPrompt(null)
    void (async () => {
      try {
        const res = await api<{ conversation: Conversation }>('/api/conversations', {
          method: 'POST',
          body: JSON.stringify({ agentId: currentAgent.id }),
        })
        const conv = res.conversation
        skipNextConversationLoadRef.current = conv.id
        setConversations((prev) => [conv, ...prev])
        setCurrentConv(conv)
        setMessages([])
        setSelectedConversationId(conv.id)
        setTimeout(() => {
          void handleSendRef.current?.(prompt, conv.id)
        }, 0)
      } catch (e) {
        pendingPromptStartedRef.current = false
        toast.error('创建会话失败', { description: (e as Error).message })
      }
    })()
  }, [pendingChatPrompt, currentAgent, sending, setPendingChatPrompt, setSelectedConversationId])

  const handleHITLDecision = useCallback(async (
    snapshotId: string,
    decision: 'approved' | 'rejected',
    allowAllForSession = false,
  ) => {
    const result = await api<{ resumeRequired: boolean }>('/api/hitl/decide', {
      method: 'POST',
      body: JSON.stringify({ snapshotId, decision, allowAllForSession }),
    })
    setMessages((previous) => previous.map((message) => ({
      ...message,
      toolCalls: message.toolCalls?.map((toolCall) => (
        (toolCall.result as { hitlSnapshotId?: string } | undefined)?.hitlSnapshotId === snapshotId
          ? { ...toolCall, result: { ...(toolCall.result as Record<string, unknown>), hitlSnapshotId: undefined, status: decision } }
          : toolCall
      )),
    })))
    if (result.resumeRequired && currentConv?.id) {
      await handleSendRef.current('继续', currentConv.id)
    }
    toast.success(decision === 'approved' ? (allowAllForSession ? '已允许当前会话的后续工具调用' : '工具调用已批准') : '工具调用已拒绝')
  }, [currentConv])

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

  // Personal 助手坞 → 输入框：把建议转成可编辑指令，避免直接静默发送。
  const handleAskPersonal = useCallback((prompt: string) => {
    setInput((previous) => {
      const next = previous.trim() ? `${previous.trim()}\n\n${prompt}` : prompt
      return next
    })
    requestAnimationFrame(() => {
      textareaRef.current?.focus()
      const length = textareaRef.current?.value.length ?? 0
      textareaRef.current?.setSelectionRange(length, length)
    })
  }, [])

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
      const res = await api<{ systemPrompt: string; label: string; triggerDream?: boolean; agentId?: string }>('/api/chat/tools', {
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

      const applyGroupEvent = (json: ChatStreamEvent & { agentId?: string; agentName?: string; totalAgents?: number; successAgents?: number }) => {
        if (json.type === 'agent_start') {
          // 创建新的流式占位消息
          currentAgentMsgId = `tmp-g-agent-${json.agentId}-${Date.now()}`
          const placeholder: GroupMessage = {
            id: currentAgentMsgId,
            groupConversationId: selectedGroupConvId,
            role: 'assistant',
            content: '',
            thinking: '',
            agentId: json.agentId || '',
            agentName: json.agentName || '',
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
          const targetId = resolveTargetMsgId(json.agentId)
          if (targetId) {
            setGroupMessages((prev) => {
              const next = prev.map((m) =>
                m.id === targetId
                  ? { ...m, toolCalls: upsertToolCall(m.toolCalls || [], {
                      tool: json.tool || '',
                      args: json.args || {},
                      result: json.result,
                      callId: json.callId,
                    }) }
                  : m
              )
              groupMessagesRef = next
              return next
            })
          }
        } else if (json.type === 'retry') {
          toast.info('智能路由重试中', { description: json.content || '正在切换候选通道' })
        } else if (json.type === 'agent_done') {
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
          totalAgents = json.totalAgents ?? 0
          successAgents = json.successAgents ?? 0
        } else if (json.type === 'error') {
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
      }

      await consumeSse(res, (data) => {
        const event = parseSseJson<ChatStreamEvent & { agentId?: string; agentName?: string; totalAgents?: number; successAgents?: number }>(data)
        if (event) applyGroupEvent(event)
      })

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
      <div className="flex h-[calc(100vh-7.5rem)] overflow-hidden rounded-2xl border border-border/60">
        <Skeleton className="hidden w-[64px] shrink-0 rounded-none lg:block" />
        <Skeleton className="flex-1 rounded-none" />
      </div>
    )
  }

  // ---------- 无智能体 ----------
  if (!currentAgent) {
    return (
      <div className="flex h-[calc(100vh-7.5rem)] items-center justify-center rounded-2xl border border-border/60 bg-card/30 p-4">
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

  const isPersonalAgent = currentAgent.type === 'personal'

  return (
    <div className="relative flex h-[calc(100vh-7.5rem)] overflow-hidden rounded-2xl border border-border/60 bg-background shadow-[0_24px_70px_-38px_rgba(15,23,42,0.45)]">
      <ChatAgentRail
        agents={agents}
        currentAgentId={currentAgent.id}
        groupMode={groupMode}
        onModeChange={setGroupMode}
        onAgentChange={handleAgentChange}
        onCreateAgent={() => setView('agents')}
      />

      {chatSidebarOpen && (
        <ChatSidebar
          currentAgent={currentAgent}
          groupMode={groupMode}
          conversations={conversations}
          groupConversations={groupConversations}
          selectedConversationId={selectedConversationId}
          selectedGroupConvId={selectedGroupConvId}
          loadingConversations={loadingConvs}
          loadingGroupConversations={loadingGroupConvs}
          onSelectConversation={(id) => {
            setSelectedConversationId(id)
            setMobileConvOpen(false)
          }}
          onSelectGroupConversation={(id) => {
            setSelectedGroupConvId(id)
            setMobileAgentOpen(false)
          }}
          onNewConversation={() => void handleNewConversation()}
          onNewGroup={() => setShowCreateGroup(true)}
          onDeleteConversation={setDeleteConvId}
          onDeleteGroupConversation={setDeleteGroupConvId}
          onManageGroup={handleOpenManageGroup}
          onOpenPersonal={() => {
            if (isPersonalAgent) setPersonalDockOpen(true)
          }}
          width={sidebarResize.width}
          resizeHandle={sidebarResize.resizeHandle}
          onCollapse={() => setChatSidebarOpen(false)}
        />
      )}

      <section className="relative flex min-w-0 flex-1 flex-col bg-[radial-gradient(circle_at_50%_0%,rgba(16,185,129,0.06),transparent_36%)]">
        <header className="flex h-[68px] shrink-0 items-center gap-2 border-b border-border/60 bg-background/75 px-3 backdrop-blur-xl sm:px-4">
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0"
            onClick={() => {
              if (window.innerWidth >= 1024) {
                setChatSidebarOpen(true)
              } else {
                setMobileAgentOpen(true)
              }
            }}
            aria-label="展开会话列表"
            title="展开会话列表"
          >
            <PanelLeft className="h-4 w-4" />
          </Button>
          {!groupMode && (
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 shrink-0 lg:hidden"
              onClick={() => setMobileConvOpen(true)}
              aria-label="打开会话列表"
            >
              <MessageSquare className="h-4 w-4" />
            </Button>
          )}

          {groupMode ? (
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500 to-purple-600 text-white shadow-md">
                <Users className="h-4.5 w-4.5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <h3 className="truncate text-sm font-semibold">
                    {currentGroupConv?.title ?? '群聊'}
                  </h3>
                  <Badge
                    variant="outline"
                    className="h-4 shrink-0 rounded-full px-1.5 text-[9px] font-normal"
                  >
                    {currentGroupConv?.agents.length ?? 0} 位成员
                  </Badge>
                </div>
                <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                  {currentGroupConv
                    ? currentGroupConv.agents.map((agent) => agent.name).slice(0, 4).join(' · ')
                    : '选择一个协作空间，或新建群聊'}
                </p>
              </div>
            </div>
          ) : (
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              <div
                className={cn(
                  'flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br text-white shadow-md',
                  agentInfo.gradient
                )}
              >
                <AgentIcon className="h-4.5 w-4.5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <h3 className="truncate text-sm font-semibold">
                    {currentConv?.title ?? `与 ${currentAgent.name} 对话`}
                  </h3>
                  <span className="hidden shrink-0 rounded-full bg-emerald-500/10 px-1.5 py-0.5 text-[9px] font-medium text-emerald-600 dark:text-emerald-400 sm:inline">
                    {agentInfo.label}
                  </span>
                </div>
                <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                  <span className="mr-1.5 inline-flex items-center gap-1">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    在线
                  </span>
                  {currentAgent.description || '随时可以开始新的任务'}
                </p>
              </div>
            </div>
          )}

          <div className="flex shrink-0 items-center gap-1">
            {isPersonalAgent && (
              <Button
                variant={personalDockOpen ? 'default' : 'outline'}
                size="sm"
                onClick={() => setPersonalDockOpen((open) => !open)}
                className={cn(
                  'h-8 gap-1 rounded-xl text-[11px]',
                  personalDockOpen
                    ? 'bg-cyan-600 text-white hover:bg-cyan-700'
                    : 'border-cyan-500/25 text-cyan-700 hover:bg-cyan-500/10 dark:text-cyan-300'
                )}
                title="切换 Personal 助手坞 (Ctrl/Cmd+J)"
              >
                {personalDockOpen ? (
                  <PanelRightClose className="h-3.5 w-3.5" />
                ) : (
                  <PanelRightOpen className="h-3.5 w-3.5" />
                )}
                <span className="hidden sm:inline">Personal</span>
              </Button>
            )}

            {!groupMode && (
              <Select
                value={currentAgent.model || ''}
                onValueChange={handleModelChange}
                disabled={switchingModel || sending}
              >
                <SelectTrigger
                  size="sm"
                  className="hidden h-8 w-[142px] gap-1 rounded-xl border-border/70 text-[11px] focus-visible:ring-emerald-500/40 md:flex"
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
            )}

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 rounded-xl"
                  aria-label="更多对话操作"
                >
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                {groupMode ? (
                  <>
                    <DropdownMenuItem
                      disabled={!currentGroupConv}
                      onClick={() => currentGroupConv && handleOpenManageGroup(currentGroupConv)}
                    >
                      <Settings className="mr-2 h-3.5 w-3.5" />
                      管理群聊
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      className="text-destructive focus:text-destructive"
                      disabled={!currentGroupConv}
                      onClick={() => currentGroupConv && setDeleteGroupConvId(currentGroupConv.id)}
                    >
                      <Trash2 className="mr-2 h-3.5 w-3.5" />
                      删除群聊
                    </DropdownMenuItem>
                  </>
                ) : (
                  <>
                    <DropdownMenuItem onClick={() => setView('workspace')}>
                      <FolderOpen className="mr-2 h-3.5 w-3.5" />
                      打开工作空间
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={!currentConv}
                      onClick={() => void handleCreateTask()}
                    >
                      <CheckSquare className="mr-2 h-3.5 w-3.5" />
                      从对话创建任务
                    </DropdownMenuItem>
                    {isPersonalAgent && (
                      <DropdownMenuItem onClick={() => setView('personal')}>
                        <Sparkles className="mr-2 h-3.5 w-3.5" />
                        完整 Personal 工作台
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      className="text-destructive focus:text-destructive"
                      disabled={!currentConv}
                      onClick={() => currentConv && setDeleteConvId(currentConv.id)}
                    >
                      <Trash2 className="mr-2 h-3.5 w-3.5" />
                      删除会话
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        {/* 消息列表 */}
        <div className="relative min-h-0 flex-1">
          <MessageList
            groupMode={groupMode}
            currentAgent={currentAgent}
            currentConv={currentConv}
            currentGroupConv={currentGroupConv}
            messages={messages}
            groupMessages={groupMessages}
            sending={sending}
            loadingMsgs={loadingMsgs}
            loadingGroupMsgs={loadingGroupMsgs}
            loadError={loadError}
            loadGroupError={loadGroupError}
            groupConversations={groupConversations}
            onNewConversation={handleNewConversation as any}
            onSend={(text, convId) => {
              if (convId) {
                handleSend(text, convId)
              } else {
                handleSend(text)
              }
            }}
            onLoadConversation={loadConversation}
            onLoadGroupConversation={loadGroupConversation}
            onCreateGroup={() => setShowCreateGroup(true)}
            onResendMessage={handleResendMessage}
            onRegenerateMessage={handleRegenerateMessage}
            onHITLDecision={handleHITLDecision}
            getAgentTypeById={getAgentTypeById}
          />
        </div>

        {/* 底部输入区 */}
        <InputArea
          groupMode={groupMode}
          sending={sending}
          input={input}
          currentConv={!!currentConv}
          hasGroupConv={!!currentGroupConv}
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
          onQuickCommand={handleQuickCommand}
          currentAgent={currentAgent}
          currentGroupConv={currentGroupConv}
          executionPolicy={executionPolicy}
          onExecutionPolicyChange={handleExecutionPolicyChange}
        />
      </section>

      {isPersonalAgent && personalDockOpen && (
        <>
          <button
            type="button"
            aria-label="关闭 Personal 助手坞"
            onClick={() => setPersonalDockOpen(false)}
            className="fixed inset-0 z-30 bg-slate-950/30 backdrop-blur-[2px] xl:hidden"
          />
          <div className="absolute inset-y-0 right-0 z-40 xl:static xl:z-auto">
            <PersonalDock
              agentId={currentAgent.id}
              agentName={currentAgent.name}
              width={dockResize.width}
              resizeHandle={dockResize.resizeHandle}
              onClose={() => setPersonalDockOpen(false)}
              onOpenWorkspace={() => setView('personal')}
              onAsk={handleAskPersonal}
            />
          </div>
        </>
      )}

      {/* ============ 对话框区 ============ */}
      <ChatDialogs
        isMobile={isMobile}
        groupMode={groupMode}
        agents={agents}
        conversations={conversations}
        groupConversations={groupConversations}
        currentAgent={currentAgent}
        loadingConvs={loadingConvs}
        mobileAgentOpen={mobileAgentOpen}
        mobileConvOpen={mobileConvOpen}
        setMobileAgentOpen={setMobileAgentOpen}
        setMobileConvOpen={setMobileConvOpen}
        deleteConvId={deleteConvId}
        setDeleteConvId={setDeleteConvId}
        deleting={deleting}
        handleConfirmDelete={handleConfirmDelete}
        deleteGroupConvId={deleteGroupConvId}
        setDeleteGroupConvId={setDeleteGroupConvId}
        deletingGroup={deletingGroup}
        handleConfirmDeleteGroup={handleConfirmDeleteGroup}
        showCreateGroup={showCreateGroup}
        setShowCreateGroup={setShowCreateGroup}
        createGroupTitle={createGroupTitle}
        setCreateGroupTitle={setCreateGroupTitle}
        createGroupDesc={createGroupDesc}
        setCreateGroupDesc={setCreateGroupDesc}
        createGroupAgentIds={createGroupAgentIds}
        toggleCreateGroupAgent={toggleCreateGroupAgent}
        creatingGroup={creatingGroup}
        handleCreateGroup={handleCreateGroup}
        showManageGroup={showManageGroup}
        setShowManageGroup={setShowManageGroup}
        manageGroupTitle={manageGroupTitle}
        setManageGroupTitle={setManageGroupTitle}
        manageGroupDesc={manageGroupDesc}
        setManageGroupDesc={setManageGroupDesc}
        manageGroupAgentIds={manageGroupAgentIds}
        toggleManageGroupAgent={toggleManageGroupAgent}
        updatingGroup={updatingGroup}
        handleUpdateGroup={handleUpdateGroup}
        managingConvId={managingConvId}
        handleOpenManageGroup={handleOpenManageGroup}
        onSetView={setView as any}
        onAgentChange={handleAgentChange as any}
        onSelectGroupConversation={(id) => setSelectedGroupConvId(id)}
        onSelectConversation={(id) => {
          setSelectedConversationId(id)
          setMobileConvOpen(false)
        }}
        onNewConversation={handleNewConversation as any}
        onSelectAgent={handleAgentChange as any}
        selectedAgentId={selectedAgentId}
        selectedConversationId={selectedConversationId}
        selectedGroupConvId={selectedGroupConvId}
        loadingGroupConvs={loadingGroupConvs}
      />
    </div>
  )
}
