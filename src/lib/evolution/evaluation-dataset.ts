import { db } from '@/lib/db'

const JSON_SENSITIVE_PATTERN = /(["'](?:api[_-]?key|authorization|token|password)["']\s*:\s*)(["'])([^"']*)\2/gi
const SENSITIVE_PATTERN = /(?:api[_-]?key|authorization|token|password)["']?\s*[:=]\s*(?:bearer\s+)?["']?(?!\[REDACTED\])[^\s,;"']+["']?/gi
const BEARER_PATTERN = /\bbearer\s+[A-Za-z0-9._~+/=-]+/gi
const SENSITIVE_KEY_PATTERN = /^(?:api[_-]?key|authorization|access[_-]?token|refresh[_-]?token|token|password|secret)$/i

export function redactEvolutionText(value: string): { value: string; redacted: boolean } {
  const redacted = value
    .replace(JSON_SENSITIVE_PATTERN, (_match, prefix: string, quote: string) => `${prefix}${quote}[REDACTED]${quote}`)
    .replace(SENSITIVE_PATTERN, '[REDACTED]')
    .replace(BEARER_PATTERN, '[REDACTED]')
  return { value: redacted, redacted: redacted !== value }
}

function redactEvolutionValue(value: unknown): { value: unknown; redacted: boolean } {
  if (typeof value === 'string') return redactEvolutionText(value)
  if (Array.isArray(value)) {
    let redacted = false
    const next = value.map((item) => {
      const result = redactEvolutionValue(item)
      redacted ||= result.redacted
      return result.value
    })
    return { value: next, redacted }
  }
  if (value && typeof value === 'object') {
    let redacted = false
    const next: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key) && item !== undefined && item !== null && item !== '') {
        next[key] = '[REDACTED]'
        redacted = true
        continue
      }
      const result = redactEvolutionValue(item)
      next[key] = result.value
      redacted ||= result.redacted
    }
    return { value: next, redacted }
  }
  return { value, redacted: false }
}

export async function createEvaluationCandidate(input: {
  agentId: string
  source: 'user_feedback' | 'auto_score' | 'execution_trace'
  inputSummary: string
  category?: string
  outcome: Record<string, unknown>
}) {
  const summary = redactEvolutionText(input.inputSummary)
  const outcomeValue = redactEvolutionValue(input.outcome)
  const outcome = { value: JSON.stringify(outcomeValue.value), redacted: outcomeValue.redacted }
  return db.evaluationCandidate.create({
    data: {
      agentId: input.agentId,
      source: input.source,
      inputSummary: summary.value.slice(0, 2000),
      category: input.category || 'general',
      outcome: outcome.value,
      redactionStatus: summary.redacted || outcome.redacted ? 'redacted' : 'clean',
    },
  })
}

export async function rejectEvaluationCandidate(agentId: string, candidateId: string) {
  const result = await db.evaluationCandidate.updateMany({
    where: { id: candidateId, agentId, status: 'pending' },
    data: { status: 'rejected' },
  })
  return result.count === 1
}

export function validateEvaluationAssertions(value: unknown): { valid: boolean; assertions: unknown[]; error?: string } {
  if (!Array.isArray(value) || value.length === 0 || value.length > 20) {
    return { valid: false, assertions: [], error: '至少需要 1 条、最多 20 条可执行断言' }
  }
  const allowed = new Set(['contains', 'not_contains', 'regex', 'max_tokens', 'max_latency_ms'])
  for (const assertion of value) {
    if (!assertion || typeof assertion !== 'object' || Array.isArray(assertion)) return { valid: false, assertions: [], error: '断言格式无效' }
    const record = assertion as Record<string, unknown>
    if (typeof record.type !== 'string' || !allowed.has(record.type)) return { valid: false, assertions: [], error: '不支持的断言类型' }
    const textual = ['contains', 'not_contains', 'regex'].includes(record.type)
    if (record.value === undefined || (textual ? typeof record.value !== 'string' : typeof record.value !== 'number')) {
      return { valid: false, assertions: [], error: '断言值类型无效' }
    }
    if (record.type === 'regex') {
      try { new RegExp(record.value as string) } catch { return { valid: false, assertions: [], error: '正则表达式无效' } }
    }
  }
  return { valid: true, assertions: value }
}

export async function confirmEvaluationCandidate(input: {
  agentId: string
  candidateId: string
  assertions: unknown[]
  scoringConfig?: Record<string, unknown>
  riskLevel?: 'standard' | 'high'
}) {
  const candidate = await db.evaluationCandidate.findFirst({
    where: { id: input.candidateId, agentId: input.agentId, status: 'pending' },
  })
  if (!candidate) return null
  const claimed = await db.evaluationCandidate.updateMany({
    where: { id: candidate.id, agentId: input.agentId, status: 'pending' },
    data: { status: 'confirmed' },
  })
  if (claimed.count !== 1) return null
  try {
    const latest = await db.evaluationCase.findFirst({
      where: { agentId: input.agentId },
      orderBy: { datasetVersion: 'desc' },
    })
    return await db.evaluationCase.create({
      data: {
        agentId: input.agentId,
        sourceId: candidate.id,
        datasetVersion: (latest?.datasetVersion || 0) + 1,
        category: candidate.category,
        input: candidate.inputSummary,
        assertions: JSON.stringify(input.assertions),
        scoringConfig: JSON.stringify(input.scoringConfig || {}),
        riskLevel: input.riskLevel || 'standard',
      },
    })
  } catch (error) {
    await db.evaluationCandidate.updateMany({
      where: { id: candidate.id, agentId: input.agentId, status: 'confirmed' },
      data: { status: 'pending' },
    }).catch(() => {})
    throw error
  }
}
