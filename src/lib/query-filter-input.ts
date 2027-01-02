// ====================================================
// 管理端查询/导出参数归一化（防止超长筛选值、畸形数值与无上限导出）
// ====================================================

export const ID_FILTER_MAX_LENGTH = 128
export const TEXT_FILTER_MAX_LENGTH = 64
export const AUDIT_ACTION_MAX_LENGTH = 128

const ISO_DATE = /^\d{4}-\d{2}-\d{2}(?:[T\s]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/
const PAYMENT_STATUSES = new Set(['pending', 'paid', 'refunded', 'closed', 'failed', 'cancelled'])

export function parseBoundedInt(
  raw: string | null,
  fallback: number,
  min: number,
  max: number,
): number {
  if (raw === null || raw.trim() === '') return fallback
  const parsed = Number(raw)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(max, Math.max(min, Math.trunc(parsed)))
}

export function parseBoundedText(
  raw: string | null,
  maxLength: number = TEXT_FILTER_MAX_LENGTH,
): string | undefined {
  if (raw === null) return undefined
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > maxLength) return undefined
  return trimmed
}

export function parseIdFilter(raw: string | null): string | undefined {
  return parseBoundedText(raw, ID_FILTER_MAX_LENGTH)
}

export function parsePaymentStatusFilter(raw: string | null): string | undefined {
  const value = parseBoundedText(raw)
  return value && PAYMENT_STATUSES.has(value) ? value : undefined
}

export function parseDateFilter(raw: string | null): Date | undefined {
  const value = parseBoundedText(raw, 40)
  if (!value || !ISO_DATE.test(value)) return undefined
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? undefined : date
}

