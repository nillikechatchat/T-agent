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
}

export function readCachedChatTask(
  conversationId: string | null | undefined
): CachedChatTask | null {
  if (!conversationId) return null
  return tasks.get(conversationId) ?? null
}

export function clearCachedChatTask(conversationId: string | null | undefined): void {
  if (!conversationId) return
  tasks.delete(conversationId)
}

export function resetChatTaskCache(): void {
  tasks.clear()
}
