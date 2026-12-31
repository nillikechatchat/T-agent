// 统一 LLM 调用错误分类与退避策略。
// 供 llm.ts（模型调用）与 task-loop / chat 恢复链路共用，避免各处重复判断错误文本。

export type LlmErrorCategory =
  | 'rate_limit'
  | 'timeout'
  | 'network'
  | 'upstream_5xx'
  | 'authentication'
  | 'billing'
  | 'bad_request'
  | 'aborted'
  | 'unknown'

export interface LlmErrorInfo {
  category: LlmErrorCategory
  retryable: boolean
  status?: number
  retryAfterMs?: number
}

export class LlmRequestError extends Error {
  status?: number
  retryAfterMs?: number
  code?: string

  constructor(
    message: string,
    options: { status?: number; retryAfterMs?: number; code?: string } = {}
  ) {
    super(message)
    this.name = 'LlmRequestError'
    this.status = options.status
    this.retryAfterMs = options.retryAfterMs
    this.code = options.code
  }
}

export interface LlmRetryPolicy {
  maxRouteAttempts: number
  maxAttemptsPerCandidate: number
  baseDelayMs: number
  maxDelayMs: number
}

function numericEnv(name: string, fallback: number): number {
  const raw = Number(process.env[name])
  return Number.isFinite(raw) && raw > 0 ? raw : fallback
}

export function getLlmRetryPolicy(): LlmRetryPolicy {
  return {
    maxRouteAttempts: Math.floor(numericEnv('LLM_MAX_ROUTE_ATTEMPTS', 4)),
    maxAttemptsPerCandidate: Math.floor(numericEnv('LLM_MAX_ATTEMPTS_PER_CANDIDATE', 2)),
    baseDelayMs: numericEnv('LLM_RETRY_BASE_DELAY_MS', 300),
    maxDelayMs: numericEnv('LLM_RETRY_MAX_DELAY_MS', 5_000),
  }
}

export function parseRetryAfterMs(
  value: string | null | undefined,
  now: number = Date.now()
): number | undefined {
  if (!value) return undefined
  const trimmed = value.trim()
  if (!trimmed) return undefined
  const seconds = Number(trimmed)
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(Math.round(seconds * 1000), 300_000)
  }
  const timestamp = Date.parse(trimmed)
  if (Number.isFinite(timestamp)) {
    return Math.max(0, Math.min(timestamp - now, 300_000))
  }
  return undefined
}

export function classifyLlmError(error: unknown): LlmErrorInfo {
  const status = (error as { status?: number } | null)?.status
  const retryAfterMs = (error as { retryAfterMs?: number } | null)?.retryAfterMs
  const message = error instanceof Error ? error.message : String(error ?? '')
  const lower = message.toLowerCase()

  if ((error instanceof Error && error.name === 'AbortError') || /\babort(?:ed)?\b/.test(lower)) {
    return { category: 'aborted', retryable: false }
  }
  if (status === 429 || /429|rate[_\s-]?limit|too many requests|频繁|限流/.test(lower)) {
    return { category: 'rate_limit', retryable: true, status: status ?? 429, retryAfterMs }
  }
  if (
    status === 402 ||
    /402|payment required|insufficient[_\s-]?(?:quota|balance|credits)|余额不足|额度不足|quota exceeded|欠费/.test(
      lower
    )
  ) {
    return { category: 'billing', retryable: false, status: status ?? 402 }
  }
  if (
    status === 401 ||
    status === 403 ||
    /401|403|unauthorized|forbidden|invalid api key|authentication|权限/.test(lower)
  ) {
    return { category: 'authentication', retryable: false, status }
  }
  if (status === 408 || /timeout|timed out|etimedout|超时/.test(lower)) {
    return { category: 'timeout', retryable: true, status: status ?? 408 }
  }
  if (status !== undefined && status >= 500) {
    return { category: 'upstream_5xx', retryable: true, status }
  }
  if (
    /5\d\d|bad gateway|service unavailable|internal server error|overloaded|upstream/.test(lower)
  ) {
    return { category: 'upstream_5xx', retryable: true, status }
  }
  if (
    status === 400 ||
    status === 404 ||
    status === 422 ||
    /invalid[_\s-]?request|context length|maximum context|max_tokens/.test(lower)
  ) {
    return { category: 'bad_request', retryable: false, status }
  }
  if (
    /network|fetch failed|econnrefused|econnreset|enotfound|socket|dns|连接失败|连接被拒绝|无法连接|网络请求失败/.test(
      lower
    )
  ) {
    return { category: 'network', retryable: true }
  }
  return { category: 'unknown', retryable: false, status }
}

export function isRetryableLlmError(error: unknown): boolean {
  return classifyLlmError(error).retryable
}

export function computeRetryDelayMs(
  attempt: number,
  retryAfterMs?: number,
  policy: Pick<LlmRetryPolicy, 'baseDelayMs' | 'maxDelayMs'> = getLlmRetryPolicy()
): number {
  if (typeof retryAfterMs === 'number' && Number.isFinite(retryAfterMs)) {
    return Math.min(Math.max(0, retryAfterMs), policy.maxDelayMs)
  }
  const exponential = policy.baseDelayMs * 2 ** Math.max(0, attempt - 1)
  return Math.min(Math.round(exponential), policy.maxDelayMs)
}

export function describeLlmError(error: unknown): string {
  const info = classifyLlmError(error)
  const message = error instanceof Error ? error.message : String(error ?? '')
  switch (info.category) {
    case 'rate_limit':
      return `模型服务限流：${message}`
    case 'timeout':
      return `模型响应超时：${message}`
    case 'network':
      return `模型服务网络异常：${message}`
    case 'upstream_5xx':
      return `模型服务暂时不可用：${message}`
    case 'authentication':
      return `模型服务鉴权失败：${message}`
    case 'billing':
      return `模型服务额度不足：${message}`
    default:
      return message || '模型调用失败'
  }
}
