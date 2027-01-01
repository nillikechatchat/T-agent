const drafts = new Map<string, string>()
const activeNewDraftAgents = new Set<string>()
let chatGroupMode = false
let selectedGroupConversationId: string | null = null

const ACTIVE_NEW_DRAFT_KEY = 'tagent:chat:active-new-draft-agents'

function loadActiveNewDraftAgents(): void {
  if (typeof window === 'undefined') return
  try {
    const raw = window.localStorage.getItem(ACTIVE_NEW_DRAFT_KEY)
    if (!raw) return
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return
    activeNewDraftAgents.clear()
    for (const item of parsed) {
      if (typeof item === 'string') activeNewDraftAgents.add(item)
    }
  } catch {
    // 忽略本地存储读取失败
  }
}

function persistActiveNewDraftAgents(): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(
      ACTIVE_NEW_DRAFT_KEY,
      JSON.stringify(Array.from(activeNewDraftAgents)),
    )
  } catch {
    // 忽略本地存储写入失败
  }
}

loadActiveNewDraftAgents()

export function conversationDraftKey(conversationId: string): string {
  return `conversation:${conversationId}`
}

export function agentNewDraftKey(agentId: string): string {
  return `agent:${agentId}:new`
}

export function groupConversationDraftKey(groupConversationId: string): string {
  return `group:${groupConversationId}`
}

export function groupNewDraftKey(agentId: string): string {
  return `group:${agentId}:new`
}

export function makeChatDraftKey(
  agentId: string | null,
  conversationId: string | null,
  newConversation: boolean
): string | null {
  if (!agentId) return null
  if (!newConversation && conversationId) {
    return conversationDraftKey(conversationId)
  }
  return agentNewDraftKey(agentId)
}

export function readChatDraft(key: string | null): string {
  if (!key) return ''
  return drafts.get(key) ?? ''
}

export function writeChatDraft(key: string | null, value: string): void {
  if (!key) return
  if (value) {
    drafts.set(key, value)
  } else {
    drafts.delete(key)
  }
}

export function clearChatDraft(key: string | null): void {
  if (key) drafts.delete(key)
}

export function setNewConversationDraftActive(
  agentId: string | null,
  active: boolean
): void {
  if (!agentId) return
  if (active) {
    activeNewDraftAgents.add(agentId)
  } else {
    activeNewDraftAgents.delete(agentId)
  }
  persistActiveNewDraftAgents()
}

export function isNewConversationDraftActive(agentId: string | null): boolean {
  return Boolean(agentId && activeNewDraftAgents.has(agentId))
}

export function readChatGroupMode(): boolean {
  return chatGroupMode
}

export function writeChatGroupMode(active: boolean): void {
  chatGroupMode = active
}

export function readSelectedGroupConversationId(): string | null {
  return selectedGroupConversationId
}

export function writeSelectedGroupConversationId(id: string | null): void {
  selectedGroupConversationId = id
}

export function resetChatDraftCache(): void {
  drafts.clear()
  activeNewDraftAgents.clear()
  chatGroupMode = false
  selectedGroupConversationId = null
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(ACTIVE_NEW_DRAFT_KEY)
    } catch {
      // 忽略本地存储清理失败
    }
  }
}
