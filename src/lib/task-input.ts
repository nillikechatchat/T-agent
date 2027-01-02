export const TASK_FIELD_LIMITS = {
  title: 200,
  description: 4000,
  prompt: 8000,
  cronExpression: 200,
  result: 20_000,
} as const

const TASK_STATUSES = new Set(['pending', 'running', 'completed', 'failed', 'cancelled'])
const TASK_PRIORITIES = new Set(['low', 'medium', 'high', 'urgent'])
const TASK_SCHEDULE_TYPES = new Set(['none', 'cron', 'interval'])

export type TaskPatchInput = {
  agentId?: string
  title?: string
  description?: string
  status?: string
  priority?: string
  progress?: number
  result?: string
  scheduleType?: string
  cronExpression?: string
  intervalMinutes?: number
  scheduleEnabled?: boolean
  prompt?: string
}

function boundedText(value: unknown, field: keyof typeof TASK_FIELD_LIMITS, allowEmpty = false): string | null {
  if (typeof value !== 'string') return null
  if (!allowEmpty && !value.trim()) return null
  if (value.length > TASK_FIELD_LIMITS[field]) return null
  return value
}

export function parseTaskPatch(body: Record<string, unknown>): { ok: true; value: TaskPatchInput } | { ok: false; error: string } {
  const parsed: TaskPatchInput = {}

  if (body.agentId !== undefined) {
    if (typeof body.agentId !== 'string' || !body.agentId.trim() || body.agentId.length > 128) {
      return { ok: false, error: 'agentId 不合法' }
    }
    parsed.agentId = body.agentId
  }
  for (const field of ['title', 'description', 'prompt', 'cronExpression'] as const) {
    if (body[field] === undefined) continue
    const text = boundedText(body[field], field, field !== 'title')
    if (text === null) {
      return { ok: false, error: `${field} 必须是字符串且不超过 ${TASK_FIELD_LIMITS[field]} 字符` }
    }
    parsed[field] = field === 'title' ? text.trim() : text
  }
  if (body.result !== undefined) {
    const text = boundedText(body.result, 'result', true)
    if (text === null) return { ok: false, error: `result 必须是字符串且不超过 ${TASK_FIELD_LIMITS.result} 字符` }
    parsed.result = text
  }
  if (body.status !== undefined) {
    if (typeof body.status !== 'string' || !TASK_STATUSES.has(body.status)) return { ok: false, error: 'status 不合法' }
    parsed.status = body.status
  }
  if (body.priority !== undefined) {
    if (typeof body.priority !== 'string' || !TASK_PRIORITIES.has(body.priority)) return { ok: false, error: 'priority 不合法' }
    parsed.priority = body.priority
  }
  if (body.scheduleType !== undefined) {
    if (typeof body.scheduleType !== 'string' || !TASK_SCHEDULE_TYPES.has(body.scheduleType)) return { ok: false, error: 'scheduleType 不合法' }
    parsed.scheduleType = body.scheduleType
  }
  if (body.progress !== undefined) {
    const value = Number(body.progress)
    if (!Number.isFinite(value) || value < 0 || value > 100) return { ok: false, error: 'progress 必须在 0-100 之间' }
    parsed.progress = Math.trunc(value)
  }
  if (body.intervalMinutes !== undefined) {
    const value = Number(body.intervalMinutes)
    if (!Number.isFinite(value) || value < 0 || value > 525_600) return { ok: false, error: 'intervalMinutes 不合法' }
    parsed.intervalMinutes = Math.trunc(value)
  }
  if (body.scheduleEnabled !== undefined) {
    if (typeof body.scheduleEnabled !== 'boolean') return { ok: false, error: 'scheduleEnabled 必须是布尔值' }
    parsed.scheduleEnabled = body.scheduleEnabled
  }

  return { ok: true, value: parsed }
}
