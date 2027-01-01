// ====================================================
// 客户端漏斗事件上报（best-effort）
// 使用 apiFetch 自动附带 CSRF token，keepalive 保证跳转时尽量送达。
// ====================================================

import { apiFetch } from '@/lib/api'
import type { CLIENT_FUNNEL_KINDS } from '@/lib/funnel-events'

type ClientFunnelKind = (typeof CLIENT_FUNNEL_KINDS)[number]

function markOnce(kind: ClientFunnelKind, onceKey: string): boolean {
  if (typeof window === 'undefined') return false
  try {
    const key = `funnel:${kind}:${onceKey}`
    if (sessionStorage.getItem(key) === '1') return false
    sessionStorage.setItem(key, '1')
    return true
  } catch {
    return true
  }
}

export function trackFunnelEvent(
  kind: ClientFunnelKind,
  options: { onceKey?: string } = {}
): void {
  if (typeof window === 'undefined') return
  if (options.onceKey && !markOnce(kind, options.onceKey)) return
  try {
    void apiFetch('/api/billing/funnel-event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind }),
      keepalive: true,
    }).catch(() => {})
  } catch {
    // 上报失败不影响主流程
  }
}
