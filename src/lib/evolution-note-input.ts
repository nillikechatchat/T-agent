export const MAX_EVOLUTION_NOTE_LENGTH = 500

export function parseEvolutionNote(raw: unknown, fallback = ''): string | null {
  if (raw === undefined || raw === null) return fallback
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (trimmed.length > MAX_EVOLUTION_NOTE_LENGTH) return null
  return trimmed || fallback
}
