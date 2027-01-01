import type { Message } from '@/components/chat/types'

export interface CachedChatMessage {
  id: string
  role: string
  content: string
  thinking?: string
  toolCalls?: Message['toolCalls']
  createdAt: string
  truncated?: boolean
  isStreaming?: boolean
}

export interface CachedChatTask {
  conversationId: string
  agentId: string
  messages: CachedChatMessage[]
  input?: string
  updatedAt: string
}

const tasks = new Map<string, CachedChatTask>()
const MAX_CACHED_TASKS = 40
const SESSION_STORAGE_KEY = 'tagent:chat:active-tasks'

function loadPersistedTasks(): void {
  if (typeof window === 'undefined') return
  try {
    const raw = window.sessionStorage.getItem(SESSION_STORAGE_KEY)
    if (!raw) return
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return
    for (const item of parsed) {
      if (
        item &&
        typeof item === 'object' &&
        typeof (item as CachedChatTask).conversationId === 'string' &&
        typeof (item as CachedChatTask).agentId === 'string' &&
        Array.isArray((item as CachedChatTask).messages)
      ) {
        tasks.set((item as CachedChatTask).conversationId, item as CachedChatTask)
      }
    }
  } catch {
    // 忽略本地存储读取失败
  }
}

function persistTasks(): void {
  if (typeof window === 'undefined') return
  try {
    window.sessionStorage.setItem(
      SESSION_STORAGE_KEY,
      JSON.stringify(Array.from(tasks.values()).slice(-MAX_CACHED_TASKS)),
    )
  } catch {
    // 容量不足或隐私模式下仅保留内存缓存
  }
}

loadPersistedTasks()

function normalizeMessage(message: Message): CachedChatMessage {
  return {
    id: message.id,
    role: message.role,
    content: message.content || '',
    thinking: message.thinking || '',
    toolCalls: message.toolCalls,
    createdAt: message.createdAt,
    truncated: message.truncated,
    isStreaming: message.isStreaming,
  }
}

export function cacheChatTask(options: {
  conversationId: string
  agentId: string
  messages: Message[]
  input?: string
}): void {
  if (!options.conversationId || !options.agentId) return
  tasks.set(options.conversationId, {
    conversationId: options.conversationId,
    agentId: options.agentId,
    messages: options.messages.map(normalizeMessage),
    input: options.input,
    updatedAt: new Date().toISOString(),
  })
  while (tasks.size > MAX_CACHED_TASKS) {
    const oldestKey = tasks.keys().next().value
    if (!oldestKey) break
    tasks.delete(oldestKey)
  }
  persistTasks()
}

export function readCachedChatTask(
  conversationId: string | null | undefined
): CachedChatTask | null {
  if (!conversationId) return null
  return tasks.get(conversationId) ?? null
}

export function clearCachedChatTask(conversationId: string | null | undefined): void {
  if (!conversationId) return
  if (tasks.delete(conversationId)) persistTasks()
}

export function resetChatTaskCache(): void {
  tasks.clear()
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.removeItem(SESSION_STORAGE_KEY)
    } catch {
      // 忽略本地存储清理失败
    }
  }
}

export interface RestoredChatMessages {
  messages: CachedChatMessage[]
  preview: string
  hasUnfinishedTask: boolean
}

export function restoreChatMessages(options: {
  history: Message[]
  cached: CachedChatTask | null
}): RestoredChatMessages {
  const { history, cached } = options
  if (!cached || cached.messages.length === 0) {
    return { messages: history, preview: '', hasUnfinishedTask: false }
  }

  const lastUserIndex = cached.messages.map((m) => m.role).lastIndexOf('user')
  const lastHistoryUserIndex = history.map((m) => m.role).lastIndexOf('user')
  const suffixStart =
    lastUserIndex > lastHistoryUserIndex ? lastUserIndex : lastHistoryUserIndex + 1
  const cachedSuffix = cached.messages.slice(suffixStart)
  const lastCached = cached.messages[cached.messages.length - 1]
  const unfinished =
    cachedSuffix.some((m) => m.isStreaming) ||
    lastCached?.isStreaming === true ||
    // 服务端尚未落库时，缓存里“用户消息 + 空助手占位”也视为未完成任务
    (history.length === 0 &&
      lastCached?.role === 'assistant' &&
      lastCached.content === '' &&
      cached.messages.length >= 2)

  if (!unfinished) {
    return { messages: history, preview: '', hasUnfinishedTask: false }
  }

  const merged =
    suffixStart >= history.length
      ? [...history, ...cachedSuffix.map((m) => ({ ...m, isStreaming: m.isStreaming ?? true }))]
      : [
          ...history.slice(0, suffixStart),
          ...cachedSuffix.map((m) => ({ ...m, isStreaming: m.isStreaming ?? true })),
        ]

  const preview =
    cached.messages
      .slice()
      .reverse()
      .find((m) => m.role === 'user')
      ?.content.slice(0, 40) || ''

  return { messages: merged, preview, hasUnfinishedTask: true }
}

export function shouldShowResumableTask(restored: RestoredChatMessages): boolean {
  return restored.hasUnfinishedTask
}
