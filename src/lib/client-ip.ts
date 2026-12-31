// ====================================================
// 客户端 IP 解析（安全默认）
//
// 背景：X-Forwarded-For / X-Real-IP 都是客户端可控的请求头。
// 若无条件信任，攻击者每请求换一个伪造 IP 即可绕过所有按 IP 的限流与审计。
//
// 策略：
// - 默认（TRUST_PROXY 未开启）：忽略代理头，使用运行时提供的连接 IP；
//   拿不到连接 IP 时回退为固定桶（所有未知来源共享配额，fail-safe）。
// - 显式设置 TRUST_PROXY=true：表示部署在可信反向代理之后，采信代理头。
// ====================================================

/** 可信代理数量：TRUST_PROXY 为数字时，取倒数第 N 段作为真实客户端 IP */
function trustedProxyHops(): number {
  const raw = process.env.TRUST_PROXY
  if (!raw) return 0
  if (raw === 'true') return 1
  const n = Number.parseInt(raw, 10)
  return Number.isFinite(n) && n > 0 ? n : 0
}

/** 从请求头中按可信跳数提取客户端 IP */
function fromProxyHeaders(headers: Headers, hops: number): string | null {
  const forwarded = headers.get('x-forwarded-for')
  if (forwarded) {
    const chain = forwarded.split(',').map((item) => item.trim()).filter(Boolean)
    if (chain.length > 0) {
      // XFF 形如 client, proxy1, proxy2；可信 hops 个代理时，真实客户端在下标 len-hops
      const index = Math.max(0, chain.length - hops)
      const candidate = chain[index]
      if (candidate) return candidate
    }
  }
  return headers.get('x-real-ip')?.trim() || null
}

/**
 * 解析客户端 IP
 * @param req NextRequest 或普通 Request
 * @param fallback 无法确定来源时使用的兜底标识（默认 'unknown'）
 */
export function resolveClientIp(
  req: { headers: Headers; ip?: string },
  fallback = 'unknown'
): string {
  const hops = trustedProxyHops()
  if (hops > 0) {
    const proxied = fromProxyHeaders(req.headers, hops)
    if (proxied) return proxied
  }
  // 运行时提供的真实连接 IP（不可伪造）
  const direct = req.ip?.trim()
  if (direct) return direct
  return fallback
}
