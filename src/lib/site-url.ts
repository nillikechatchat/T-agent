// ====================================================
// 站点公开地址：用于 sitemap / robots / Open Graph 等 SEO 输出。
// 优先读取 NEXT_PUBLIC_SITE_URL，未配置时回退到本地开发地址。
// ====================================================

const FALLBACK_SITE_URL = 'http://localhost:3000'

export function getSiteUrl(env: Record<string, string | undefined> = process.env): string {
  const raw = env.NEXT_PUBLIC_SITE_URL || env.SITE_URL || env.APP_URL
  if (!raw) return FALLBACK_SITE_URL
  try {
    const url = new URL(raw)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return FALLBACK_SITE_URL
    return url.origin
  } catch {
    return FALLBACK_SITE_URL
  }
}
