const drafts = new Map<string, string>()
const activeNewDraftAgents = new Set<string>()
let chatGroupMode = false
let selectedGroupConversationId: string | null = null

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
}
