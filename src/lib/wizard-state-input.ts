import type { WizardState } from '@/lib/wizard-config'

export const WIZARD_FIELD_LIMITS = {
  string: 500,
  shortString: 120,
  list: 50,
  painPoints: 30,
  nestedKeys: 50,
} as const

function boundedString(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  if (value.length > max) return null
  return value
}

function sanitizeList(value: unknown, maxItems: number, maxLength: number): string[] | null {
  if (!Array.isArray(value)) return null
  if (value.length > maxItems) return null
  const items: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') return null
    const trimmed = item.trim()
    if (!trimmed) continue
    if (trimmed.length > maxLength) return null
    if (!items.includes(trimmed)) items.push(trimmed)
  }
  return items
}

function sanitizePainPoints(value: unknown): WizardState['painPoints'] | null {
  if (value === undefined) return null
  if (!Array.isArray(value)) return null
  if (value.length > WIZARD_FIELD_LIMITS.painPoints) return null
  const points: WizardState['painPoints'] = []
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') return null
    const item = raw as Record<string, unknown>
    const id = boundedString(item.id, WIZARD_FIELD_LIMITS.shortString)
    const label = boundedString(item.label, WIZARD_FIELD_LIMITS.shortString)
    const description = boundedString(item.description, WIZARD_FIELD_LIMITS.string)
    if (!id || !label || description === null) return null
    points.push({ id, label, description, selected: item.selected === true })
  }
  return points
}

function sanitizeNestedObject(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  if (Object.keys(record).length > WIZARD_FIELD_LIMITS.nestedKeys) return null
  for (const nested of Object.values(record)) {
    if (typeof nested === 'string' && nested.length > WIZARD_FIELD_LIMITS.string) return null
  }
  return record
}

export function sanitizeWizardStateBody(body: Record<string, unknown>):
  | { ok: true; value: Partial<WizardState> }
  | { ok: false; error: string } {
  const sanitized: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(body)) {
    if (typeof value === 'string') {
      if (value.length > WIZARD_FIELD_LIMITS.string) return { ok: false, error: `${key} 过长` }
      sanitized[key] = value
    } else if (Array.isArray(value)) {
      if (key === 'painPoints') {
        const points = sanitizePainPoints(value)
        if (points === null) return { ok: false, error: 'painPoints 格式或长度不合法' }
        sanitized[key] = points
      } else {
        const list = sanitizeList(value, WIZARD_FIELD_LIMITS.list, WIZARD_FIELD_LIMITS.shortString)
        if (list === null) return { ok: false, error: `${key} 列表不合法或过长` }
        sanitized[key] = list
      }
    } else if (value && typeof value === 'object') {
      if (key === 'architecture' || key === 'preferences') {
        const nested = sanitizeNestedObject(value)
        if (nested === null) return { ok: false, error: `${key} 不合法` }
        sanitized[key] = nested
      } else {
        sanitized[key] = value
      }
    } else {
      sanitized[key] = value
    }
  }
  return { ok: true, value: sanitized as Partial<WizardState> }
}
