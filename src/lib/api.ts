// ====================================================
// 前端 API 客户端
// 自动携带 CSRF token（从 cookie 读取，写入 X-CSRF-Token header）
// 自动处理 401（跳转登录）和 429（速率限制提示）
// ====================================================

import { dispatchQuotaExceeded, type QuotaSnapshot } from '@/lib/quota-events'

// 从 cookie 中读取指定名称的值
function getCookie(name: string): string | null {
  if (typeof document === 'undefined') return null
  const match = document.cookie.match(new RegExp('(?:^|; )' + name.replace(/([.$?*|{}()[\]\\/+^])/g, '\\$1') + '=([^;]*)'))
  return match ? decodeURIComponent(match[1]) : null
}

// 写操作方法集合
const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

function readCsrfCookie(): string | null {
  return getCookie('t-agent-csrf')
}

/** 向服务端申请全新的 CSRF token（服务端会覆盖 cookie） */
async function refreshCsrfToken(): Promise<string | null> {
  try {
    const res = await fetch('/api/auth/csrf', { credentials: 'same-origin', cache: 'no-store' })
    if (!res.ok) return null
    const data = (await res.json()) as { token?: string }
    return data.token || readCsrfCookie()
  } catch {
    return null
  }
}

/** 判断响应是否为 CSRF 校验失败（不消耗原始响应体） */
async function isCsrfRejection(res: Response): Promise<boolean> {
  if (res.status !== 403) return false
  try {
    const body = (await res.clone().json()) as { code?: string }
    return body?.code === 'CSRF_INVALID' || body?.code === 'CSRF_MISSING'
  } catch {
    return false
  }
}

/**
 * 带 CSRF token 的 fetch 封装（保留原始 Response，供 SSE / FormData / 流式读取使用）
 * - 写操作自动附带 X-CSRF-Token
 * - 遇到 CSRF 校验失败（含 token 过期/被轮换）时刷新 token 后自动重试一次
 */
export async function apiFetch(url: string, options: RequestInit = {}): Promise<Response> {
  const method = (options.method || 'GET').toUpperCase()
  const isWrite = WRITE_METHODS.has(method)

  const buildHeaders = (overrideToken?: string | null) => {
    const headers = new Headers(options.headers || {})
    if (!isWrite) return headers
    const token = overrideToken || readCsrfCookie()
    if (token) headers.set('X-CSRF-Token', token)
    return headers
  }

  let res = await fetch(url, { ...options, headers: buildHeaders() })

  // token 缺失/过期/被轮换：刷新后重试一次（仅一次，避免死循环）
  if (isWrite && (await isCsrfRejection(res))) {
    const token = await refreshCsrfToken()
    if (token) {
      res = await fetch(url, { ...options, headers: buildHeaders(token) })
    }
  }

  // 401：统一跳转登录，避免直接调用 apiFetch 的下载/上传等链路静默失败
  if (res.status === 401 && typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
    window.location.href = '/login'
  }

  // 429：与 api() 一致地广播配额事件，触发产品内配额提示
  if (res.status === 429) {
    const quotaBody = (await res.clone().json().catch(() => null)) as {
      error?: string
      code?: string
      quota?: QuotaSnapshot
      exceeded?: boolean
    } | null
    if (quotaBody?.code === 'USAGE_QUOTA_EXCEEDED' || (quotaBody?.exceeded && quotaBody?.quota)) {
      dispatchQuotaExceeded({
        message: quotaBody?.error || '用量已达上限',
        quota: quotaBody.quota,
        source: 'api-fetch',
      })
    }
  }

  return res
}

export async function api<T>(
  url: string,
  options?: RequestInit
): Promise<T> {
  const headers = new Headers(options?.headers || {})
  if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json')

  // 复用 apiFetch 的 CSRF 附加与自动重试逻辑
  const res = await apiFetch(url, { ...options, headers })

  // apiFetch 已统一处理 401 跳转登录
  if (res.status === 401) {
    throw new Error('未登录或会话已过期')
  }

  // 429：速率限制（apiFetch 已广播配额事件，这里只负责抛错给调用方）
  if (res.status === 429) {
    const retryAfter = res.headers.get('Retry-After')
    const body = (await res.clone().json().catch(() => null)) as {
      error?: string
      code?: string
      quota?: QuotaSnapshot
      exceeded?: boolean
    } | null
    const msg = body?.error
      || (retryAfter
      ? `请求过于频繁，请在 ${retryAfter} 秒后重试`
      : '请求过于频繁，请稍后再试')
    throw new Error(msg)
  }

  // 403 且为只读账号：给出明确原因，避免用户误以为是系统故障
  if (res.status === 403) {
    const body = (await res.clone().json().catch(() => null)) as
      | { code?: string; error?: string }
      | null
    if (body?.code === 'READ_ONLY') {
      throw new Error(body.error || '当前账号为只读权限，无法执行该操作')
    }
  }

  if (!res.ok) {
    const txt = await res.text()
    throw new Error(txt || `请求失败 (${res.status})`)
  }
  return res.json() as Promise<T>
}
