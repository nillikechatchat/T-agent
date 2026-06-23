// ====================================================
// 前端 API 客户端
// 自动携带 CSRF token（从 cookie 读取，写入 X-CSRF-Token header）
// 自动处理 401（跳转登录）和 429（速率限制提示）
// ====================================================

// 从 cookie 中读取指定名称的值
function getCookie(name: string): string | null {
  if (typeof document === 'undefined') return null
  const match = document.cookie.match(new RegExp('(?:^|; )' + name.replace(/([.$?*|{}()[\]\\/+^])/g, '\\$1') + '=([^;]*)'))
  return match ? decodeURIComponent(match[1]) : null
}

// 写操作方法集合
const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

export async function api<T>(
  url: string,
  options?: RequestInit
): Promise<T> {
  const method = (options?.method || 'GET').toUpperCase()
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options?.headers as Record<string, string> || {}),
  }

  // 写操作自动携带 CSRF token
  if (WRITE_METHODS.has(method)) {
    // SSE 流式端点豁免
    const isSse = url.endsWith('/stream') || url.endsWith('/sse')
    if (!isSse) {
      const csrfToken = getCookie('t-agent-csrf')
      if (csrfToken) {
        headers['X-CSRF-Token'] = csrfToken
      }
    }
  }

  const res = await fetch(url, {
    ...options,
    headers,
  })

  // 401：跳转登录
  if (res.status === 401) {
    if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
      window.location.href = '/login'
    }
    throw new Error('未登录或会话已过期')
  }

  // 429：速率限制
  if (res.status === 429) {
    const retryAfter = res.headers.get('Retry-After')
    const msg = retryAfter
      ? `请求过于频繁，请在 ${retryAfter} 秒后重试`
      : '请求过于频繁，请稍后再试'
    throw new Error(msg)
  }

  if (!res.ok) {
    const txt = await res.text()
    throw new Error(txt || `请求失败 (${res.status})`)
  }
  return res.json() as Promise<T>
}
