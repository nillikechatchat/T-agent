export const MEMORY_EVIDENCE_SOURCES = [
  'rag',
  'memory_match',
  'importance_fallback',
  'shared_experience',
] as const

export type MemoryEvidenceSource = (typeof MEMORY_EVIDENCE_SOURCES)[number]

export interface MemoryEvidence {
  memoryId: string
  weight: number
  source: MemoryEvidenceSource
  rank: number
}

export interface MemoryEvidenceInput {
  memoryId: string
  source?: string
  weight?: number
  score?: number
}

export interface MemoryCreditBalance {
  helpfulCredits: number
  harmfulCredits: number
}

export interface MemoryFeedbackCreditRow {
  feedback: string
  weight: number
}

const MAX_EVIDENCE_ITEMS = 8
const MAX_MEMORY_ID_LENGTH = 128

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value))
}

function nonNegative(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0
}

function normalizeSource(value: unknown): MemoryEvidenceSource {
  return MEMORY_EVIDENCE_SOURCES.includes(value as MemoryEvidenceSource)
    ? value as MemoryEvidenceSource
    : 'rag'
}

function roundCredit(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000
}

export function normalizeMemoryEvidence(
  inputs: MemoryEvidenceInput[],
  maxItems = MAX_EVIDENCE_ITEMS
): MemoryEvidence[] {
  if (!Array.isArray(inputs) || inputs.length === 0) return []
  const limit = Math.max(1, Math.min(MAX_EVIDENCE_ITEMS, Math.floor(maxItems) || MAX_EVIDENCE_ITEMS))
  const merged = new Map<string, { raw: number; source: MemoryEvidenceSource; order: number }>()

  inputs.forEach((input, index) => {
    const memoryId = typeof input?.memoryId === 'string' ? input.memoryId.trim() : ''
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(memoryId) || memoryId.length > MAX_MEMORY_ID_LENGTH) return
    const numericWeight = typeof input.score === 'number' && Number.isFinite(input.score)
      ? input.score
      : input.weight
    const raw = typeof numericWeight === 'number' && Number.isFinite(numericWeight) && numericWeight > 0
      ? numericWeight
      : 1 / (index + 1)
    const existing = merged.get(memoryId)
    if (existing) {
      existing.raw = Math.max(existing.raw, raw)
      return
    }
    merged.set(memoryId, {
      raw,
      source: normalizeSource(input.source),
      order: index,
    })
  })

  const selected = [...merged.entries()]
    .sort((left, right) => left[1].order - right[1].order)
    .slice(0, limit)
  const totalRaw = selected.reduce((sum, [, item]) => sum + item.raw, 0)
  if (selected.length === 0 || totalRaw <= 0) return []

  return selected.map(([memoryId, item], index) => ({
    memoryId,
    weight: roundCredit(item.raw / totalRaw),
    source: item.source,
    rank: index + 1,
  }))
}

export function parseMemoryEvidence(raw: unknown): MemoryEvidence[] {
  let value = raw
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw)
    } catch {
      return []
    }
  }
  if (!Array.isArray(value)) return []

  const inputs: MemoryEvidenceInput[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const record = item as Record<string, unknown>
    if (typeof record.memoryId !== 'string') continue
    inputs.push({
      memoryId: record.memoryId,
      source: typeof record.source === 'string' ? record.source : undefined,
      weight: typeof record.weight === 'number' ? record.weight : undefined,
    })
  }
  return normalizeMemoryEvidence(inputs)
}

export function getMemoryUtility(memory: Partial<MemoryCreditBalance>): number {
  const helpful = nonNegative(memory.helpfulCredits)
  const harmful = nonNegative(memory.harmfulCredits)
  return (helpful + 1) / (helpful + harmful + 2)
}

export function getFeedbackConfidence(memory: Partial<MemoryCreditBalance>): number {
  const total = nonNegative(memory.helpfulCredits) + nonNegative(memory.harmfulCredits)
  return clamp01(total / 4)
}

export function getFeedbackAdjustedImportance(
  importance: number,
  memory: Partial<MemoryCreditBalance>
): number {
  const base = Number.isFinite(importance) ? clamp01(importance) : 0.5
  const total = nonNegative(memory.helpfulCredits) + nonNegative(memory.harmfulCredits)
  if (total <= 0) return base
  const utility = getMemoryUtility(memory)
  const maximumAdjustment = utility >= 0.5 ? 0.2 : 0.4
  const adjustment = (utility - 0.5) * maximumAdjustment * getFeedbackConfidence(memory)
  return clamp01(base + adjustment)
}

export function sumMemoryFeedbackCredits(rows: MemoryFeedbackCreditRow[]): MemoryCreditBalance {
  let helpful = 0
  let harmful = 0
  for (const row of rows) {
    const weight = Number.isFinite(row.weight) ? Math.max(0, row.weight) : 0
    if (row.feedback === 'positive') helpful += weight
    if (row.feedback === 'negative' || row.feedback === 'corrected') harmful += weight
  }
  return {
    helpfulCredits: roundCredit(helpful),
    harmfulCredits: roundCredit(harmful),
  }
}
