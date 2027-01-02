'use client'

// 智能体对话视图：左侧会话列表 + 右侧聊天主区
// 子组件已拆分至 src/components/chat/ 目录

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { api, apiFetch } from '@/lib/api'
import { copyMarkdownToClipboard } from '@/lib/clipboard'
import { dispatchQuotaExceeded, type QuotaSnapshot } from '@/lib/quota-events'
import { consumeSse, parseSseJson } from '@/lib/sse-client'
import { rememberConversationId, useAppStore } from '@/lib/store'
import {
  buildConversationDeepLink,
  buildViewDeepLink,
} from '@/lib/workspace-deep-links'
import {
  resolveRestoredConversationId,
  shouldResetChatForAgent,
  sortConversationsForRestore,
} from '@/lib/chat-conversation-restore'
import {
  agentNewDraftKey,
  clearChatDraft,
  conversationDraftKey,
  groupConversationDraftKey,
  groupNewDraftKey,
  isNewConversationDraftActive,
  makeChatDraftKey,
  readChatDraft,
  readChatGroupMode,
  readSelectedGroupConversationId,
  setNewConversationDraftActive,
  writeChatGroupMode,
  writeChatDraft,
  writeSelectedGroupConversationId,
} from '@/lib/chat-draft-cache'
import {
  cacheChatTask,
  clearCachedChatTask,
  readCachedChatTask,
  restoreChatMessages,
  shouldShowResumableTask,
} from '@/lib/chat-task-cache'
import {
  matchSlashCommands,
  parseSlashCommand,
  type SlashCommand,
} from '@/lib/chat-slash-commands'
import { MAX_CHAT_MESSAGE_LENGTH, CHAT_MESSAGE_TOO_LONG_MESSAGE } from '@/lib/chat-limits'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState } from '@/components/ui/feedback'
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
  FolderOpen,
  MessageSquare,
  Download,
  Copy,
  Settings,
  MoreHorizontal,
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
import { ChatSidebar } from '@/components/chat/chat-sidebar'
import { PersonalDock } from '@/components/chat/personal-dock'
import { ChatComposerHeader } from '@/components/chat/chat-composer-header'
import { PendingApprovalPanel } from '@/components/chat/pending-approval-panel'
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
import type { PendingApprovalView } from '@/lib/hitl-pending'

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
  const [pendingApprovals, setPendingApprovals] = useState<PendingApprovalView[]>([])
  const [resumableTask, setResumableTask] = useState<{ conversationId: string; preview: string } | null>(null)

  const [loadingAgents, setLoadingAgents] = useState(true)
  const [loadingConvs, setLoadingConvs] = useState(false)
  const [loadingMsgs, setLoadingMsgs] = useState(false)
  const [sending, setSending] = useState(false)
  // 模型切换中（避免重复触发）
  const [switchingModel, setSwitchingModel] = useState(false)
  // 消息加载错误（用于 ErrorState 渲染）
  const [loadError, setLoadError] = useState<string | null>(null)
  const [loadGroupError, setLoadGroupError] = useState<string | null>(null)

  // 历史会话抽屉（桌面覆盖、移动端 Sheet）
  const isMobile = useIsMobile()
  const [historyOpen, setHistoryOpen] = useState(false)
  const [newConversationDraft, setNewConversationDraft] = useState(false)
  const newConversationDraftRef = useRef(false)
  const [personalDockOpen, setPersonalDockOpen] = useState(false)
  const [messageSearchOpen, setMessageSearchOpen] = useState(false)
  const historyResize = usePanelResize({
    storageKey: 'chat.historyWidth',
    min: CHAT_SIDEBAR_MIN,
    max: CHAT_SIDEBAR_MAX,
    defaultWidth: 300,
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
  const [slashCommandIndex, setSlashCommandIndex] = useState(0)
  const [slashMenuDismissed, setSlashMenuDismissed] = useState(false)
  const quickCommandRef = useRef<
    ((cmd: string, overrideText?: string) => Promise<void>) | null
  >(null)
  const handleCreateTaskRef = useRef<((titleOverride?: string) => Promise<void>) | null>(null)
  const [deleting, setDeleting] = useState(false)

  // 文件上传 + 联网检索 + 快捷指令
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const [uploadedFile, setUploadedFile] = useState<UploadedFile | null>(null)
  const [uploading, setUploading] = useState(false)
  const [uploadHint, setUploadHint] = useState<string | null>(null)
  // 群聊模式（持久化）
  const [groupMode, setGroupMode] = useState(() => readChatGroupMode())
  const [groupConversations, setGroupConversations] = useState<GroupConversation[]>([])
  const [selectedGroupConvId, setSelectedGroupConvId] = useState<string | null>(() =>
    readSelectedGroupConversationId()
  )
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
  const previousAgentIdRef = useRef<string | null>(null)
  const activeConversationIdRef = useRef<string | null>(null)
  const activeAgentIdRef = useRef<string | null>(null)
  const currentAgentIdRef = useRef<string | null>(null)
  const messagesRef = useRef<Message[]>([])
  const inputRef = useRef('')
  const sendingRef = useRef(false)

  // 当前选中的智能体（store 优先，否则取第一个）
  const currentAgent = useMemo(() => {
    if (selectedAgentId) {
      return agents.find((a) => a.id === selectedAgentId) ?? null
    }
    return agents[0] ?? null
  }, [agents, selectedAgentId])

  // 用户可用的 Personal Agent：优先当前选中的 personal，其次列表里的第一个 personal。
  // 让聊天界面在任意智能体下都能打开 Personal 助手坞，而不必先切换到 Personal 智能体。
  const personalAgent = useMemo(() => {
    if (currentAgent?.type === 'personal') return currentAgent
    return agents.find((a) => a.type === 'personal') ?? null
  }, [agents, currentAgent])

  const draftKey = useMemo(
    () => {
      if (!currentAgent) return null
      if (groupMode) {
        return selectedGroupConvId
          ? groupConversationDraftKey(selectedGroupConvId)
          : groupNewDraftKey(currentAgent.id)
      }
      return makeChatDraftKey(
        currentAgent.id,
        selectedConversationId,
        newConversationDraft
      )
    },
    [
      currentAgent,
      groupMode,
      newConversationDraft,
      selectedConversationId,
      selectedGroupConvId,
    ]
  )
  const hydratedDraftKeyRef = useRef<string | null>(null)
  const skipNextDraftSaveRef = useRef(false)

  useEffect(() => {
    if (!draftKey) {
      hydratedDraftKeyRef.current = null
      return
    }
    const saved = readChatDraft(draftKey)
    hydratedDraftKeyRef.current = draftKey
    skipNextDraftSaveRef.current = true
    setInput(saved)
    setMentionQuery(null)
  }, [draftKey])

  useEffect(() => {
    if (!draftKey || hydratedDraftKeyRef.current !== draftKey) return
    if (skipNextDraftSaveRef.current) {
      skipNextDraftSaveRef.current = false
      return
    }
    writeChatDraft(draftKey, input)
  }, [draftKey, input])

  useEffect(() => {
    activeConversationIdRef.current = currentConv?.id ?? null
    activeAgentIdRef.current = currentAgent?.id ?? null
    currentAgentIdRef.current = currentAgent?.id ?? null
    messagesRef.current = messages
    inputRef.current = input
    sendingRef.current = sending
  })

  // 当前会话同步到地址栏，便于刷新、分享和从通知直达同一会话
  useEffect(() => {
    if (typeof window === 'undefined') return
    try {
      const url = new URL(window.location.href)
      const withView = buildViewDeepLink(url.search, 'chat')
      url.search = buildConversationDeepLink(withView, currentConv?.id ?? null)
      window.history.replaceState(null, '', url.toString())
      rememberConversationId(currentConv?.id ?? null)
    } catch {
      // 地址栏不可写时不影响聊天
    }
  }, [currentConv?.id])

  // 浏览器前进/后退或外部链接切换会话时，恢复对应会话
  useEffect(() => {
    const syncConversationFromLocation = () => {
      const params = new URLSearchParams(window.location.search)
      const requested = params.get('conversation')
      if (!requested) {
        if (selectedConversationId !== null) setSelectedConversationId(null)
        return
      }
      if (requested === selectedConversationId) return
      if (currentAgent?.id) setNewConversationDraftActive(currentAgent.id, false)
      newConversationDraftRef.current = false
      setNewConversationDraft(false)
      setSelectedConversationId(requested)
    }
    window.addEventListener('popstate', syncConversationFromLocation)
    return () => window.removeEventListener('popstate', syncConversationFromLocation)
  }, [currentAgent?.id, selectedConversationId, setSelectedConversationId])

  useEffect(() => {
    const conversationId = activeConversationIdRef.current
    const agentId = activeAgentIdRef.current
    if (conversationId && agentId) {
      cacheChatTask({
        conversationId,
        agentId,
        messages,
        input,
      })
    }
  }, [messages, input])

  useEffect(() => {
    return () => {
      const conversationId = activeConversationIdRef.current
      const agentId = activeAgentIdRef.current
      if (conversationId && agentId && (sendingRef.current || messagesRef.current.length > 0)) {
        cacheChatTask({
          conversationId,
          agentId,
          messages: messagesRef.current,
          input: inputRef.current,
        })
      }
    }
  }, [])

  useEffect(() => {
    if (!personalAgent) {
      setPersonalDockOpen(false)
    }
  }, [personalAgent])

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPersonalDockOpen(false)
        setMessageSearchOpen(false)
        return
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault()
        setMessageSearchOpen(true)
        return
      }
      if (
        (event.metaKey || event.ctrlKey) &&
        event.key.toLowerCase() === 'j' &&
        personalAgent
      ) {
        event.preventDefault()
        setPersonalDockOpen((open) => !open)
      }
    }
    window.addEventListener('keydown', handleShortcut)
    return () => window.removeEventListener('keydown', handleShortcut)
  }, [personalAgent])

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

  // 智能体变化时，加载该智能体的会话列表（支持标题与消息内容检索）
  const loadConversations = useCallback(async (agentId: string, query = ''): Promise<Conversation[]> => {
    setLoadingConvs(true)
    try {
      const params = new URLSearchParams({ agentId })
      if (query.trim()) params.set('q', query.trim())
      const res = await api<{ conversations: Conversation[] }>(
        `/api/conversations?${params.toString()}`
      )
      const sorted = sortConversationsForRestore(res.conversations)
      setConversations(sorted)
      return sorted
    } catch (e) {
      toast.error('加载会话失败', { description: (e as Error).message })
      return []
    } finally {
      setLoadingConvs(false)
    }
  }, [])

  useEffect(() => {
    const previousAgentId = previousAgentIdRef.current
    const nextAgentId = currentAgent?.id ?? null
    const agentChanged = shouldResetChatForAgent(previousAgentId, nextAgentId)
    const draftActive = nextAgentId
      ? isNewConversationDraftActive(nextAgentId)
      : false
    if (agentChanged && previousAgentId) {
      setNewConversationDraftActive(previousAgentId, false)
    }
    if (nextAgentId) {
      previousAgentIdRef.current = nextAgentId
    }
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
      void loadConversations(currentAgent.id).then((items) => {
        if (cancelled || newConversationDraftRef.current) return
        const currentSavedId = useAppStore.getState().selectedConversationId
        const restoredId = resolveRestoredConversationId(items, currentSavedId)
        if (restoredId !== currentSavedId) {
          setSelectedConversationId(restoredId)
        }
      })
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
    if (agentChanged) {
      newConversationDraftRef.current = false
      setNewConversationDraft(false)
      setSelectedConversationId(null)
      setCurrentConv(null)
      setMessages([])
      setPendingApprovals([])
      setInput('')
      setUploadedFile(null)
      setResumableTask(null)
    }
    if (nextAgentId) {
      newConversationDraftRef.current = draftActive
      setNewConversationDraft(draftActive)
      if (draftActive) {
        setSelectedConversationId(null)
      }
    }
    setHistoryOpen(false)
    return () => {
      cancelled = true
    }
  }, [currentAgent?.id])

  // 加载会话详情
  const loadConversation = useCallback(async (convId: string) => {
    setPendingApprovals([])
    setLoadingMsgs(true)
    setLoadError(null)
    try {
      const res = await api<{ conversation: Conversation & { messages: Message[] } }>(
        `/api/conversations/${convId}`
      )
      setCurrentConv(res.conversation)
      const history = res.conversation.messages ?? []
      const cached = readCachedChatTask(convId)
      const restored = restoreChatMessages({
        history,
        cached: cached?.agentId === currentAgentIdRef.current ? cached : null,
      })
      if (restored.hasUnfinishedTask) {
        setMessages(restored.messages)
      } else {
        setMessages((prev) => (prev.length > history.length ? prev : history))
      }
      if (shouldShowResumableTask(restored)) {
        setResumableTask({
          conversationId: convId,
          preview: restored.preview || '上一轮任务',
        })
      } else {
        setResumableTask(null)
      }
      if (cached?.input && !inputRef.current) {
        setInput(cached.input)
      }
    } catch (e) {
      const msg = (e as Error).message
      setLoadError(msg)
      toast.error('加载会话失败', { description: msg })
    } finally {
      setLoadingMsgs(false)
    }
  }, [])

  const refreshPendingApprovals = useCallback(async (conversationId: string) => {
    try {
      const res = await api<{ snapshots: PendingApprovalView[] }>(
        `/api/hitl/pending?conversationId=${encodeURIComponent(conversationId)}`
      )
      setPendingApprovals(res.snapshots || [])
    } catch {
      // 审批恢复是增强能力，加载失败不阻断聊天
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
      rememberConversationId(selectedConversationId)
      if (skipNextConversationLoadRef.current === selectedConversationId) {
        skipNextConversationLoadRef.current = null
      } else {
        loadConversation(selectedConversationId)
      }
    } else {
      setCurrentConv(null)
      setMessages([])
      setResumableTask(null)
    }
  }, [selectedConversationId, loadConversation])

  // 首次进入聊天页时，如果 URL/本地记忆指向的会话属于其他智能体，先切到该智能体再恢复任务
  useEffect(() => {
    const targetId = useAppStore.getState().selectedConversationId
    if (!targetId || loadingAgents || agents.length === 0) return
    if (currentAgent?.id) return
    api<{ conversation: { agentId: string } }>(`/api/conversations/${targetId}`)
      .then((res) => {
        const owner = agents.find((a) => a.id === res.conversation.agentId)
        if (owner && useAppStore.getState().selectedConversationId === targetId) {
          setSelectedAgentId(owner.id)
        }
      })
      .catch(() => {})
  }, [agents, loadingAgents, currentAgent?.id, setSelectedAgentId])

  useEffect(() => {
    if (groupMode || !currentConv?.id || sending) return
    void refreshPendingApprovals(currentConv.id)
  }, [currentConv?.id, groupMode, sending, refreshPendingApprovals])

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

  // 新对话先进入草稿，首条消息发送时再创建会话，避免产生空会话。
  const handleNewConversation = useCallback(() => {
    const agentId = currentAgent?.id ?? null
    setNewConversationDraftActive(agentId, true)
    newConversationDraftRef.current = true
    setNewConversationDraft(true)
    setSelectedConversationId(null)
    setCurrentConv(null)
    setMessages([])
    setPendingApprovals([])
    setInput(readChatDraft(agentId ? agentNewDraftKey(agentId) : null))
    setUploadedFile(null)
    setHistoryOpen(false)
    setResumableTask(null)
    if (currentConv?.id) {
      clearCachedChatTask(currentConv.id)
    }
  }, [currentAgent?.id, setSelectedConversationId])

  // 新对话快捷键：与主流 Agent 的 Cmd/Ctrl+Shift+O 一致
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === 'o') {
        event.preventDefault()
        handleNewConversation()
      }
      if ((event.metaKey || event.ctrlKey) && event.key === 'k') {
        event.preventDefault()
        setHistoryOpen(true)
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [handleNewConversation])

  // 切换智能体
  const handleAgentChange = (agentId: string) => {
    setSelectedAgentId(agentId)
    setHistoryOpen(false)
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
  const handleSend = async (
    overrideContent?: string,
    overrideConvId?: string,
    attempt = 0,
    options?: { skipPersistUserMessage?: boolean },
  ) => {
    let content = (overrideContent ?? input).trim()
    if (!content || sending) return
    const originalContent = content
    if (content.length > MAX_CHAT_MESSAGE_LENGTH) {
      toast.error(CHAT_MESSAGE_TOO_LONG_MESSAGE)
      return
    }

    if (!overrideConvId && /^\/new$/i.test(content)) {
      clearChatDraft(draftKey)
      setInput('')
      handleNewConversation()
      return
    }

    const slashCommand = parseSlashCommand(content)
    if (!overrideConvId && slashCommand?.command.id === 'help') {
      setInput('')
      toast.info('可用斜杠指令', {
        description: '输入 / 后可用方向键选择：搜索、总结、翻译、代码、分析、头脑风暴、建任务、做梦',
      })
      return
    }
    if (!overrideConvId && slashCommand?.command.id === 'new') {
      clearChatDraft(draftKey)
      setInput('')
      handleNewConversation()
      return
    }
    if (!overrideConvId && slashCommand?.command.kind === 'quick' && slashCommand.command.quickCommand) {
      if (!slashCommand.args && slashCommand.command.id !== 'summarize' && slashCommand.command.id !== 'dream') {
        toast.info(`请在 ${slashCommand.command.command} 后补充内容`)
        return
      }
      setInput('')
      await quickCommandRef.current?.(slashCommand.command.quickCommand, slashCommand.args)
      return
    }

    // 新对话首条消息惰性创建会话，避免进入聊天页就产生空会话
    let convId = overrideConvId ?? currentConv?.id ?? selectedConversationId
    if (!convId && !currentAgent) return
    if (
      !convId &&
      !newConversationDraftRef.current &&
      conversations.length > 0
    ) {
      const recent = conversations[0]
      convId = recent.id
      setCurrentConv(recent)
      setSelectedConversationId(recent.id)
    }
    if (!convId && currentAgent) {
      try {
        const quotaRes = await apiFetch('/api/usage/quota', { cache: 'no-store' })
        if (quotaRes.status === 429) {
          const quotaBody = await quotaRes.json().catch(() => null) as {
            error?: string
            code?: string
            quota?: QuotaSnapshot
            exceeded?: boolean
          } | null
          if (quotaBody?.code === 'USAGE_QUOTA_EXCEEDED' || (quotaBody?.exceeded && quotaBody?.quota)) {
            setInput(originalContent)
            dispatchQuotaExceeded({
              message: quotaBody.error || '当前套餐额度已用尽',
              quota: quotaBody.quota,
              source: 'chat',
            })
            return
          }
        }
      } catch {
        // 预检查失败不阻塞发送，服务端仍会做最终配额校验。
      }
      try {
        const title = content.length > 32 ? `${content.slice(0, 32)}…` : content
        const res = await api<{ conversation: Conversation }>('/api/conversations', {
          method: 'POST',
          body: JSON.stringify({ agentId: currentAgent.id, title }),
        })
        convId = res.conversation.id
        skipNextConversationLoadRef.current = convId
        newConversationDraftRef.current = false
        setNewConversationDraft(false)
        setNewConversationDraftActive(currentAgent.id, false)
        clearChatDraft(agentNewDraftKey(currentAgent.id))
        setConversations((prev) => [res.conversation, ...prev])
        setCurrentConv(res.conversation)
        setSelectedConversationId(convId)
        setMessages([])
      } catch (e) {
        toast.error('创建会话失败', { description: (e as Error).message })
        return
      }
    }
    if (!convId) return

    // 快速发送时若最近会话仍在异步加载，先补齐历史消息，避免只显示本轮对话。
    if (!currentConv && skipNextConversationLoadRef.current !== convId) {
      try {
        const res = await api<{ conversation: Conversation & { messages: Message[] } }>(
          `/api/conversations/${convId}`
        )
        setCurrentConv(res.conversation)
        setMessages(res.conversation.messages ?? [])
      } catch {
        // 会话详情加载失败时仍允许发送，由消息接口返回真实错误。
      }
    }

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
      const res = await apiFetch(`/api/conversations/${convId}/messages/stream`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          content,
          executionPolicy,
          ...(options?.skipPersistUserMessage ? { skipPersistUserMessage: true } : {}),
        }),
        signal: abortRef.current.signal,
      })

      if (!res.ok) {
        const errorBody = await res.json().catch(() => null) as {
          error?: string
          retryAfter?: number
          code?: string
          quota?: QuotaSnapshot
          exceeded?: boolean
        } | null
        if (errorBody?.code === 'USAGE_QUOTA_EXCEEDED' || (errorBody?.exceeded && errorBody?.quota)) {
          setMessages((prev) => prev.filter((m) => m.id !== optimisticUser.id && m.id !== optimisticAssistant.id))
          setInput(originalContent)
          dispatchQuotaExceeded({
            message: errorBody.error || '当前套餐额度已用尽',
            quota: errorBody.quota,
            source: 'chat',
          })
          return
        }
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
      setResumableTask(null)
      if (convId) {
        clearCachedChatTask(convId)
      }

      // 刷新会话列表
      if (currentAgent) {
        loadConversations(currentAgent.id)
      }
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') {
        // 用户主动终止，保留已生成的部分内容，仅重置流式状态
        setMessages(prev => prev.map(m => m.isStreaming ? { ...m, isStreaming: false } : m))
        cacheChatTask({
          conversationId: convId,
          agentId: currentAgent?.id ?? '',
          messages: messagesRef.current.map((m) => ({ ...m, isStreaming: false })),
          input: inputRef.current,
        })
        setResumableTask({
          conversationId: convId,
          preview: content.slice(0, 40) || '上一轮任务',
        })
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
  // 编辑用户消息：更新原消息并清理其后回复，然后重发
  const handleEditMessage = useCallback(async (message: Message, nextContent: string) => {
    if (!currentConv?.id || sending || message.role !== 'user') return
    const trimmed = nextContent.trim()
    if (!trimmed || trimmed.length > MAX_CHAT_MESSAGE_LENGTH) {
      toast.error(CHAT_MESSAGE_TOO_LONG_MESSAGE)
      return
    }
    try {
      setSending(true)
      const result = await api<{
        message: { id: string; content: string }
        removedAfter: number
      }>(`/api/conversations/${currentConv.id}/messages/${message.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ content: trimmed }),
      })
      setMessages((prev) => {
        const index = prev.findIndex((item) => item.id === result.message.id)
        if (index < 0) return prev
        return prev.slice(0, index + 1).map((item) =>
          item.id === result.message.id ? { ...item, content: result.message.content } : item
        )
      })
      toast.success('已更新消息，正在重新生成回复')
      // PATCH 已负责落库和截断；重发时明确跳过用户消息持久化，避免一条编辑产生两条记录。
      await handleSendRef.current(trimmed, currentConv.id, 0, { skipPersistUserMessage: true })
    } catch (e) {
      toast.error('编辑失败', { description: (e as Error).message })
    } finally {
      setSending(false)
    }
  }, [currentConv, sending])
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

  // 从 Personal Agent 等视图携带一次提示词跳转过来：复用当前/最近会话并立即执行。
  const pendingPromptStartedRef = useRef(false)
  useEffect(() => {
    if (!pendingChatPrompt || pendingPromptStartedRef.current) return
    if (!currentAgent || sending || loadingConvs) return
    pendingPromptStartedRef.current = true
    const prompt = pendingChatPrompt
    setPendingChatPrompt(null)
    newConversationDraftRef.current = false
    setNewConversationDraft(false)
    setNewConversationDraftActive(currentAgent.id, false)
    setTimeout(() => {
      void handleSendRef.current?.(prompt)
    }, 0)
  }, [pendingChatPrompt, currentAgent, sending, loadingConvs, setPendingChatPrompt])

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
    setPendingApprovals((previous) => previous.filter((approval) => approval.id !== snapshotId))
    if (result.resumeRequired && currentConv?.id) {
      await handleSendRef.current('继续', currentConv.id)
    }
    if (currentConv?.id) {
      void refreshPendingApprovals(currentConv.id)
    }
    toast.success(decision === 'approved' ? (allowAllForSession ? '已允许当前会话的后续工具调用' : '工具调用已批准') : '工具调用已拒绝')
  }, [currentConv, refreshPendingApprovals])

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

  const slashCommands = useMemo(() => {
    if (groupMode || slashMenuDismissed) return []
    return matchSlashCommands(input)
  }, [groupMode, input, slashMenuDismissed])
  const activeSlashIndex =
    slashCommands.length === 0 ? 0 : slashCommandIndex % slashCommands.length

  // 处理输入变化，检测 @ 提及
  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value
    setInput(val)
    setSlashCommandIndex(0)
    setSlashMenuDismissed(false)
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

  const selectSlashCommand = (command: SlashCommand) => {
    setSlashMenuDismissed(true)
    setSlashCommandIndex(0)
    if (command.kind === 'action') {
      if (command.id === 'new') {
        clearChatDraft(draftKey)
        setInput('')
        handleNewConversation()
      } else if (command.id === 'help') {
        toast.info('可用斜杠指令', {
          description: '输入 / 后可用方向键选择：搜索、总结、翻译、代码、分析、头脑风暴、建任务、做梦',
        })
      }
      return
    }
    if (command.quickCommand) {
      const args = parseSlashCommand(input)?.args ?? ''
      const text = command.id === 'summarize' || command.id === 'dream' ? args : input.replace(/^\/[^\s]*\s*/, '')
      setInput('')
      void quickCommandRef.current?.(command.quickCommand, text)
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
    if (slashCommands.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setSlashCommandIndex((index) => (index + 1) % slashCommands.length)
        return
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        setSlashCommandIndex(
          (index) => (index - 1 + slashCommands.length) % slashCommands.length
        )
        return
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault()
        const selected = slashCommands[activeSlashIndex]
        if (selected) selectSlashCommand(selected)
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        setSlashMenuDismissed(true)
        return
      }
    }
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
      const remaining = conversations.filter((c) => c.id !== deleteConvId)
      setConversations(remaining)
      clearChatDraft(conversationDraftKey(deleteConvId))
      clearCachedChatTask(deleteConvId)
      if (selectedConversationId === deleteConvId) {
        newConversationDraftRef.current = false
        setNewConversationDraft(false)
        setSelectedConversationId(remaining[0]?.id ?? null)
        setCurrentConv(null)
        setMessages([])
        setPendingApprovals([])
        setResumableTask(null)
      }
      toast.success('会话已删除')
      setDeleteConvId(null)
    } catch (e) {
      toast.error('删除失败', { description: (e as Error).message })
    } finally {
      setDeleting(false)
    }
  }

  const handleRenameConversation = useCallback(
    async (id: string, title: string): Promise<boolean> => {
      try {
        const res = await api<{ conversation: Conversation }>(
          `/api/conversations/${id}`,
          {
            method: 'PATCH',
            body: JSON.stringify({ title }),
          }
        )
        const updated = res.conversation
        setConversations((prev) =>
          prev.map((conversation) =>
            conversation.id === id ? { ...conversation, ...updated } : conversation
          )
        )
        setCurrentConv((prev) =>
          prev?.id === id ? { ...prev, ...updated } : prev
        )
        toast.success('会话已重命名')
        return true
      } catch (e) {
        toast.error('重命名失败', { description: (e as Error).message })
        return false
      }
    },
    []
  )

  const handleTogglePinnedConversation = useCallback(
    async (id: string, pinned: boolean): Promise<boolean> => {
      try {
        const res = await api<{ conversation: Conversation }>(
          `/api/conversations/${id}`,
          {
            method: 'PATCH',
            body: JSON.stringify({ pinned }),
          }
        )
        const updated = res.conversation
        setConversations((prev) => {
          const next = prev.map((conversation) =>
            conversation.id === id ? { ...conversation, ...updated } : conversation
          )
          return sortConversationsForRestore(next)
        })
        setCurrentConv((prev) =>
          prev?.id === id ? { ...prev, ...updated } : prev
        )
        toast.success(pinned ? '会话已置顶' : '会话已取消置顶')
        return true
      } catch (e) {
        toast.error(pinned ? '置顶失败' : '取消置顶失败', { description: (e as Error).message })
        return false
      }
    },
    []
  )

  const downloadConversationExport = useCallback(async (url: string, fallbackName: string) => {
    const res = await apiFetch(url)
    if (!res.ok) {
      const body = await res.json().catch(() => null) as { error?: string } | null
      throw new Error(body?.error || `导出失败 (${res.status})`)
    }
    const contentDisposition = res.headers.get('Content-Disposition') || ''
    const utf8Match = contentDisposition.match(/filename\*=UTF-8''([^;]+)/i)
    const plainMatch = contentDisposition.match(/filename="?([^";]+)"?/i)
    const filename = utf8Match
      ? decodeURIComponent(utf8Match[1])
      : plainMatch?.[1] || fallbackName
    const blob = await res.blob()
    const objectUrl = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = objectUrl
    anchor.download = filename
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    URL.revokeObjectURL(objectUrl)
  }, [])

  const handleExportCurrentConversation = useCallback(async () => {
    if (!currentConv) {
      toast.info('请先选择一个会话')
      return
    }
    try {
      await downloadConversationExport(
        `/api/conversations/${currentConv.id}/export`,
        'conversation.md'
      )
      toast.success('会话已导出为 Markdown')
    } catch (e) {
      toast.error('导出失败', { description: (e as Error).message })
    }
  }, [currentConv, downloadConversationExport])

  const handleCopyCurrentConversation = useCallback(async () => {
    if (!currentConv) {
      toast.info('请先选择一个会话')
      return
    }
    try {
      const res = await apiFetch(`/api/conversations/${currentConv.id}/export`)
      if (!res.ok) {
        const body = await res.json().catch(() => null) as { error?: string } | null
        throw new Error(body?.error || `复制失败 (${res.status})`)
      }
      const markdown = await res.text()
      await copyMarkdownToClipboard(markdown)
      toast.success('已复制会话 Markdown')
    } catch (e) {
      toast.error('复制失败', { description: (e as Error).message })
    }
  }, [currentConv])

  const handleExportGroupConversation = useCallback(async () => {
    if (!currentGroupConv) {
      toast.info('请先选择一个群聊')
      return
    }
    try {
      await downloadConversationExport(
        `/api/group-chat/${currentGroupConv.id}/export`,
        'group-chat.md'
      )
      toast.success('群聊已导出为 Markdown')
    } catch (e) {
      toast.error('导出失败', { description: (e as Error).message })
    }
  }, [currentGroupConv, downloadConversationExport])

  // 清空当前对话输入
  const handleClearInput = () => setInput('')

  // Personal 助手坞 → 输入框：把建议转成可编辑指令，避免直接静默发送。
  const handleAskPersonal = useCallback((prompt: string) => {
    // 若当前不是 Personal 智能体，先切换到 Personal，避免把助理指令发给普通智能体。
    if (personalAgent && currentAgent && personalAgent.id !== currentAgent.id) {
      setSelectedAgentId(personalAgent.id)
      setGroupMode(false)
      writeChatGroupMode(false)
    }
    setInput((previous) => {
      const next = previous.trim() ? `${previous.trim()}\n\n${prompt}` : prompt
      return next
    })
    requestAnimationFrame(() => {
      textareaRef.current?.focus()
      const length = textareaRef.current?.value.length ?? 0
      textareaRef.current?.setSelectionRange(length, length)
    })
  }, [currentAgent, personalAgent])

  // 文件上传（按钮选择与拖拽共用同一校验与提示链路）
  const uploadChatFile = async (file: File) => {
    setUploading(true)
    try {
      setUploadHint(null)
      if (uploadedFile?.previewUrl) URL.revokeObjectURL(uploadedFile.previewUrl)
      const formData = new FormData()
      formData.append('file', file)
      const res = await apiFetch('/api/chat/upload', { method: 'POST', body: formData })
      const data = await res.json()
      if (data.ok) {
        const isImage = Boolean(data.isImage || file.type.startsWith('image/'))
        const previewUrl = isImage && typeof URL !== 'undefined' && URL.createObjectURL
          ? URL.createObjectURL(file)
          : undefined
        setUploadedFile({
          name: data.file.name,
          size: data.file.size,
          content: data.textContent || '',
          previewUrl,
          isImage,
        })
        toast.success(data.message)
      } else {
        const reason = data.error || '上传失败'
        setUploadHint(reason)
        toast.error(reason)
      }
    } catch (err) {
      const reason = (err as Error).message
      setUploadHint(`上传失败：${reason}`)
      toast.error('上传失败', { description: reason })
    } finally {
      setUploading(false)
    }
  }

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    await uploadChatFile(file)
    // 重置 input 以便重复上传同一文件
    e.target.value = ''
  }

  // 快捷指令
  const handleQuickCommand = async (cmd: string, overrideText?: string) => {
    const text = (overrideText ?? input).trim()
    // /建任务 直接创建任务
    if (cmd === 'task') {
      if (!text) { toast.info('请先输入任务标题'); return }
      await handleCreateTaskRef.current?.(text)
      return
    }
    if (!text && cmd !== 'summarize' && cmd !== 'dream') {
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
          const dreamRes = await apiFetch(`/api/agents/${currentAgent.id}/dreams`, { method: 'POST' })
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
  useEffect(() => {
    quickCommandRef.current = handleQuickCommand
  })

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
      writeSelectedGroupConversationId(null)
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
      writeSelectedGroupConversationId(res.conversation.id)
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
    if (content.length > MAX_CHAT_MESSAGE_LENGTH) {
      toast.error(CHAT_MESSAGE_TOO_LONG_MESSAGE)
      return
    }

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
      const res = await apiFetch(`/api/group-chat/${selectedGroupConvId}/messages/stream`, {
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
      clearChatDraft(groupConversationDraftKey(deleteGroupConvId))
      if (selectedGroupConvId === deleteGroupConvId) {
        setSelectedGroupConvId(null)
        writeSelectedGroupConversationId(null)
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
  const handleCreateTask = async (titleOverride?: string) => {
    if (!currentAgent || !currentConv) return
    // 取最后几条消息作为上下文
    const recentMsgs = messages.slice(-4).map(m => `${m.role}: ${m.content.slice(0, 200)}`).join('\n')
    try {
      const res = await api<{ task: { id: string; title: string } }>('/api/tasks', {
        method: 'POST',
        body: JSON.stringify({
          agentId: currentAgent.id,
          title: (titleOverride ?? input).trim() || `基于对话：${currentConv.title}`,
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
  useEffect(() => {
    handleCreateTaskRef.current = handleCreateTask
  })

  // ---------- 加载中 ----------
  if (loadingAgents) {
    return (
      <div className="flex h-[calc(100vh-7.5rem)] flex-col overflow-hidden rounded-2xl border border-border/60">
        <Skeleton className="h-[58px] shrink-0 rounded-none" />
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

  const isPersonalAgent = currentAgent.type === 'personal'
  const displayTitle = groupMode
    ? currentGroupConv?.title ?? '群聊'
    : newConversationDraft
      ? '新对话'
      : currentConv?.title ?? `与 ${currentAgent.name} 对话`
  const headerSubtitle = groupMode
    ? currentGroupConv
      ? `${currentGroupConv.agents.length} 位成员 · ${currentGroupConv.agents
          .map((agent) => agent.name)
          .slice(0, 3)
          .join('、')}`
      : '选择一个协作空间，或新建群聊'
    : newConversationDraft
      ? '发送首条消息后自动保存到最近会话'
      : currentAgent.description || '随时可以开始新的任务'

  const selectConversation = (id: string) => {
    setNewConversationDraftActive(currentAgent.id, false)
    newConversationDraftRef.current = false
    setNewConversationDraft(false)
    setSelectedConversationId(id)
    setHistoryOpen(false)
  }

  const selectGroupConversation = (id: string) => {
    setSelectedGroupConvId(id)
    writeSelectedGroupConversationId(id)
    setHistoryOpen(false)
  }

  const changeMode = (nextGroupMode: boolean) => {
    writeChatGroupMode(nextGroupMode)
    setGroupMode(nextGroupMode)
  }

  return (
    <div className="relative flex h-[calc(100vh-7.5rem)] overflow-hidden rounded-2xl border border-border/60 bg-background shadow-[0_24px_70px_-38px_rgba(15,23,42,0.45)]">
      <section className="relative flex min-w-0 flex-1 flex-col bg-[radial-gradient(circle_at_50%_0%,rgba(16,185,129,0.06),transparent_36%)]">
        <ChatComposerHeader
          agents={agents}
          currentAgent={currentAgent}
          currentTitle={displayTitle}
          subtitle={headerSubtitle}
          groupMode={groupMode}
          newChatLabel={groupMode ? '新建群聊' : '新对话'}
          onToggleHistory={() => setHistoryOpen((open) => !open)}
          onAgentChange={handleAgentChange}
          onNewChat={() => {
            if (groupMode) {
              setShowCreateGroup(true)
            } else {
              handleNewConversation()
            }
          }}
          onToggleSearch={() => setMessageSearchOpen((open) => !open)}
          searchOpen={messageSearchOpen}
          onOpenPersonal={() => setPersonalDockOpen((open) => !open)}
          personalOpen={personalDockOpen}
          extraActions={
            <>
              {!groupMode && modelsByProvider.length > 0 && (
                <Select
                  value={currentAgent.model || ''}
                  onValueChange={handleModelChange}
                  disabled={switchingModel || sending}
                >
                  <SelectTrigger
                    size="sm"
                    className="hidden h-8 w-[132px] gap-1 rounded-xl border-border/70 text-[11px] focus-visible:ring-emerald-500/40 md:flex"
                    aria-label="切换模型"
                  >
                    <SelectValue placeholder="选择模型" />
                  </SelectTrigger>
                  <SelectContent>
                    {modelsByProvider.map((group) => (
                      <SelectGroup key={group.key}>
                        <SelectLabel className="text-[10px]">{group.label}</SelectLabel>
                        {group.models.map((model) => (
                          <SelectItem key={model.id} value={model.id} className="text-xs">
                            {model.name}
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
                      <DropdownMenuItem onClick={() => setShowCreateGroup(true)}>
                        <Users className="mr-2 h-3.5 w-3.5" />
                        新建群聊
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        disabled={!currentGroupConv}
                        onClick={() => currentGroupConv && handleOpenManageGroup(currentGroupConv)}
                      >
                        <Settings className="mr-2 h-3.5 w-3.5" />
                        管理群聊
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        disabled={!currentGroupConv}
                        onClick={() => void handleExportGroupConversation()}
                      >
                        <Download className="mr-2 h-3.5 w-3.5" />
                        导出群聊 Markdown
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={() => changeMode(false)}>
                        <MessageSquare className="mr-2 h-3.5 w-3.5" />
                        返回单聊
                      </DropdownMenuItem>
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
                      <DropdownMenuItem
                        disabled={!currentConv}
                        onClick={() => void handleCreateTask()}
                      >
                        <CheckSquare className="mr-2 h-3.5 w-3.5" />
                        从对话创建任务
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        disabled={!currentConv}
                        onClick={() => void handleExportCurrentConversation()}
                      >
                        <Download className="mr-2 h-3.5 w-3.5" />
                        导出会话 Markdown
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        disabled={!currentConv}
                        onClick={() => void handleCopyCurrentConversation()}
                      >
                        <Copy className="mr-2 h-3.5 w-3.5" />
                        复制会话 Markdown
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => setView('workspace')}>
                        <FolderOpen className="mr-2 h-3.5 w-3.5" />
                        打开工作空间
                      </DropdownMenuItem>
                      {isPersonalAgent && (
                        <DropdownMenuItem onClick={() => setView('personal')}>
                          <Sparkles className="mr-2 h-3.5 w-3.5" />
                          完整 Personal 工作台
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={() => changeMode(true)}>
                        <Users className="mr-2 h-3.5 w-3.5" />
                        切换到群聊
                      </DropdownMenuItem>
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
            </>
          }
        />

        {/* 消息列表 */}
        <div className="relative min-h-0 flex-1">
          {!groupMode && resumableTask && (
            <div className="absolute left-1/2 top-3 z-10 -translate-x-1/2">
              <div className="flex items-center gap-2 rounded-full border border-amber-400/40 bg-amber-50/95 px-3 py-1.5 text-xs text-amber-800 shadow-sm dark:bg-amber-950/60 dark:text-amber-200">
                <span className="font-medium">发现未完成任务</span>
                <span className="truncate max-w-[180px] text-amber-700/80 dark:text-amber-300/80">
                  {resumableTask.preview}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-6 rounded-full px-2 text-[11px]"
                  onClick={() => {
                    setResumableTask(null)
                    void handleSendRef.current?.('继续', resumableTask.conversationId)
                  }}
                >
                  继续任务
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-6 rounded-full px-2 text-[11px]"
                  onClick={() => setResumableTask(null)}
                >
                  忽略
                </Button>
              </div>
            </div>
          )}
          <MessageList
            searchOpen={messageSearchOpen}
            onToggleSearch={() => setMessageSearchOpen((open) => !open)}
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
            onEditMessage={handleEditMessage}
            onHITLDecision={handleHITLDecision}
            getAgentTypeById={getAgentTypeById}
          />
        </div>

        {!groupMode && pendingApprovals.length > 0 && (
          <PendingApprovalPanel
            approvals={pendingApprovals}
            onDecision={handleHITLDecision}
          />
        )}

        {/* 底部输入区 */}
        <InputArea
          groupMode={groupMode}
          sending={sending}
          input={input}
          currentConv={groupMode ? !!currentGroupConv : !loadingConvs}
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
          slashCommands={slashCommands}
          slashCommandIndex={activeSlashIndex}
          onSelectSlashCommand={selectSlashCommand}
          uploadedFile={uploadedFile}
          onFileUpload={handleFileUpload}
          onClearUploadedFile={() => {
            if (uploadedFile?.previewUrl) URL.revokeObjectURL(uploadedFile.previewUrl)
            setUploadedFile(null)
          }}
          onDropFile={(file) => void uploadChatFile(file)}
          uploading={uploading}
          uploadHint={uploadHint}
          onQuickCommand={handleQuickCommand}
          currentAgent={currentAgent}
          currentGroupConv={currentGroupConv}
          executionPolicy={executionPolicy}
          onExecutionPolicyChange={handleExecutionPolicyChange}
        />
      </section>

      {historyOpen && (
        <>
          <button
            type="button"
            aria-label="关闭历史会话"
            onClick={() => setHistoryOpen(false)}
            className="absolute inset-0 z-30 bg-slate-950/25 backdrop-blur-[2px]"
          />
          <div
            className="absolute inset-y-0 left-0 z-40 w-[88vw] max-w-[340px] lg:w-auto lg:max-w-none"
            style={isMobile ? undefined : { width: historyResize.width }}
          >
            <ChatSidebar
              currentAgent={currentAgent}
              showPersonalEntry={Boolean(personalAgent)}
              groupMode={groupMode}
              conversations={conversations}
              groupConversations={groupConversations}
              selectedConversationId={selectedConversationId}
              selectedGroupConvId={selectedGroupConvId}
              loadingConversations={loadingConvs}
              loadingGroupConversations={loadingGroupConvs}
              onSelectConversation={selectConversation}
              onSelectGroupConversation={selectGroupConversation}
              onNewConversation={handleNewConversation}
              onNewGroup={() => {
                setHistoryOpen(false)
                setShowCreateGroup(true)
              }}
              onRenameConversation={handleRenameConversation}
              onTogglePinnedConversation={handleTogglePinnedConversation}
              onDeleteConversation={setDeleteConvId}
              onDeleteGroupConversation={setDeleteGroupConvId}
              onManageGroup={handleOpenManageGroup}
              onOpenPersonal={() => {
                if (personalAgent) {
                  setHistoryOpen(false)
                  setPersonalDockOpen(true)
                }
              }}
              onSearch={(query) => {
                if (currentAgent) void loadConversations(currentAgent.id, query)
              }}
              overlay
              onModeChange={changeMode}
              width={isMobile ? undefined : historyResize.width}
              resizeHandle={isMobile ? undefined : historyResize.resizeHandle}
              onCollapse={() => setHistoryOpen(false)}
            />
          </div>
        </>
      )}

      {personalAgent && personalDockOpen && (
        <>
          <button
            type="button"
            aria-label="关闭 Personal 助手坞"
            onClick={() => setPersonalDockOpen(false)}
            className="fixed inset-0 z-30 bg-slate-950/30 backdrop-blur-[2px] xl:hidden"
          />
          <div className="absolute inset-y-0 right-0 z-40 xl:static xl:z-auto">
            <PersonalDock
              agentId={personalAgent.id}
              agentName={personalAgent.name}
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
        agents={agents}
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
      />
    </div>
  )
}
