export interface ConversationIdentity {
  id: string
  pinned?: boolean
  updatedAt?: string
}

export function shouldResetChatForAgent(
  previousAgentId: string | null,
  nextAgentId: string | null
): boolean {
  return (
    previousAgentId !== null &&
    nextAgentId !== null &&
    previousAgentId !== nextAgentId
  )
}

export function resolveRestoredConversationId(
  items: ConversationIdentity[],
  savedId: string | null
): string | null {
  if (savedId) {
    return items.some((item) => item.id === savedId) ? savedId : null
  }
  return items[0]?.id ?? null
}

export function sortConversationsForRestore<T extends ConversationIdentity>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const pinnedDelta = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))
    if (pinnedDelta !== 0) return pinnedDelta
    const updatedDelta = new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime()
    if (updatedDelta !== 0) return updatedDelta
    return a.id.localeCompare(b.id)
  })
}
