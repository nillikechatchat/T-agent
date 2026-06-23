// ====================================================
// Matrix Bridge 转发工具
// 平台后端 → Matrix Bridge mini-service（localhost:3004）
// 服务端到服务端调用，不走 Caddy，无需 XTransformPort
// ====================================================

/** Bridge 服务地址（mini-services/matrix-bridge，端口 3004） */
const BRIDGE_BASE_URL =
  process.env.MATRIX_BRIDGE_URL || 'http://localhost:3004'

/**
 * 调用 Matrix Bridge 的 HTTP API。
 *
 * @param path 以 / 开头的路径，如 `/api/matrix/login`
 * @param options.method HTTP 方法，默认 POST
 * @param options.body 请求体对象（自动 JSON.stringify）
 * @returns bridge 返回的 JSON 数据
 * @throws 当 bridge 返回非 2xx 或 fetch 失败时抛 Error（带 errcode 上下文）
 */
export async function callBridge<T = unknown>(
  path: string,
  options?: { method?: string; body?: any }
): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${BRIDGE_BASE_URL}${path}`, {
      method: options?.method || 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: options?.body ? JSON.stringify(options.body) : undefined,
    })
  } catch (e) {
    // fetch 网络错误（bridge 未启动 / 端口未监听）
    throw new Error(
      `无法连接 Matrix Bridge 服务 (${BRIDGE_BASE_URL})，请确认 mini-service 已启动：${(e as Error).message}`
    )
  }

  // 解析 JSON（即使非 2xx 也尝试解析，bridge 错误响应也是 JSON）
  let data: any = null
  try {
    data = await res.json()
  } catch {
    // 非 JSON 响应
    if (!res.ok) {
      throw new Error(`Bridge ${path} 返回 ${res.status} ${res.statusText}`)
    }
    return undefined as unknown as T
  }

  if (!res.ok) {
    const errMsg = data?.error || `Bridge ${path} 失败 (${res.status})`
    const err = new Error(errMsg) as Error & { errcode?: string; status?: number }
    if (data?.errcode) err.errcode = data.errcode
    err.status = res.status
    throw err
  }

  return data as T
}

/**
 * 判断当前 bridge 是否健康（不依赖 Matrix 账号）。
 * 用于 /api/matrix/status 在 bridge 不可达时给出明确提示。
 */
export async function isBridgeHealthy(): Promise<boolean> {
  try {
    const res = await fetch(`${BRIDGE_BASE_URL}/health`, {
      method: 'GET',
      signal: AbortSignal.timeout(2000),
    })
    return res.ok
  } catch {
    return false
  }
}
