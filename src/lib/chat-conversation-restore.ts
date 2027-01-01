export interface ConversationIdentity {
  id: string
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
