export function readConversationDeepLink(search: string): string | null {
  try {
    const value = new URLSearchParams(search).get('conversation')
    if (!value) return null
    const trimmed = value.trim()
    return trimmed.length > 0 ? trimmed.slice(0, 200) : null
  } catch {
    return null
  }
}

export function buildConversationDeepLink(search: string, conversationId: string | null): string {
  const params = new URLSearchParams(search)
  if (conversationId) params.set('conversation', conversationId)
  else params.delete('conversation')
  const query = params.toString()
  return query ? `?${query}` : ''
}

export function buildViewDeepLink(search: string, view: string | null): string {
  const params = new URLSearchParams(search)
  if (view) params.set('view', view)
  else params.delete('view')
  if (view !== 'settings') params.delete('tab')
  if (view !== 'chat') params.delete('conversation')
  const query = params.toString()
  return query ? `?${query}` : ''
}

export function readDeepLinkView(search: string): string | null {
  try {
    const value = new URLSearchParams(search).get('view')
    return value?.trim() || null
  } catch {
    return null
  }
}
