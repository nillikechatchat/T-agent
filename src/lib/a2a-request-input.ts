// ====================================================
// A2A 外部请求路径参数边界（供 tasks / tasks/[id] 共用）
// ====================================================

const ID_MAX_LENGTH = 128
const SAFE_ID_PATTERN = /^[A-Za-z0-9._:-]+$/

export function normalizeA2AAgentId(value: string | null): string {
  if (!value || value.length > ID_MAX_LENGTH) return 'default'
  const trimmed = value.trim()
  return trimmed.length > 0 && trimmed.length <= ID_MAX_LENGTH ? trimmed : 'default'
}

export function isSafeA2ATaskId(value: string): boolean {
  return value.length > 0 && value.length <= ID_MAX_LENGTH && SAFE_ID_PATTERN.test(value)
}
