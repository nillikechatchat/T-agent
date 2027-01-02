export interface SearchableMessage {
  id: string
  role: string
  content: string
  thinking?: string
}

export interface MessageMatch {
  id: string
  role: string
  snippet: string
  field: 'content' | 'thinking'
}

const DEFAULT_LIMIT = 200
const SNIPPET_RADIUS = 42

function makeSnippet(text: string, index: number, queryLength: number): string {
  const start = Math.max(0, index - SNIPPET_RADIUS)
  const end = Math.min(text.length, index + queryLength + SNIPPET_RADIUS)
  const prefix = start > 0 ? '…' : ''
  const suffix = end < text.length ? '…' : ''
  return `${prefix}${text.slice(start, end).replace(/\s+/g, ' ').trim()}${suffix}`
}

export function findMessageMatches(
  messages: readonly SearchableMessage[],
  query: string,
  limit = DEFAULT_LIMIT,
): MessageMatch[] {
  const needle = query.trim().toLocaleLowerCase()
  if (!needle || limit <= 0) return []

  const matches: MessageMatch[] = []
  for (const message of messages) {
    if (matches.length >= limit) break
    const fields: Array<{ field: 'content' | 'thinking'; text: string }> = [
      { field: 'content', text: message.content || '' },
      { field: 'thinking', text: message.thinking || '' },
    ]
    for (const { field, text } of fields) {
      if (matches.length >= limit) break
      const index = text.toLocaleLowerCase().indexOf(needle)
      if (index < 0) continue
      matches.push({
        id: message.id,
        role: message.role,
        field,
        snippet: makeSnippet(text, index, needle.length),
      })
    }
  }
  return matches
}

export function nextSearchMatchIndex(
  current: number,
  delta: number,
  total: number,
): number {
  if (total <= 0) return -1
  if (current < 0) return delta < 0 ? total - 1 : 0
  return (((current + delta) % total) + total) % total
}

export function messageDomId(id: string): string {
  return `chat-message-${id.replace(/[^a-zA-Z0-9_-]/g, '_')}`
}
