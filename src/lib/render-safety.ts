// 聊天内容渲染的安全策略：限制可执行/可导航的链接与图片地址。

const SAFE_LINK_PROTOCOLS = new Set(['http:', 'https:', 'mailto:'])
const SAFE_IMAGE_PROTOCOLS = new Set(['http:', 'https:'])

/** 判断 Markdown 链接是否可安全渲染；相对路径与片段允许。 */
export function isSafeLinkHref(href: string | null | undefined): boolean {
  if (!href) return false
  const trimmed = href.trim()
  if (!trimmed) return false
  if (trimmed.startsWith('#') || trimmed.startsWith('/')) return true
  try {
    const url = new URL(trimmed, 'https://example.invalid')
    return SAFE_LINK_PROTOCOLS.has(url.protocol)
  } catch {
    return false
  }
}

/**
 * 判断图片地址是否可安全加载。
 * data: 仅允许位图（PNG/JPEG/GIF/WebP），拒绝 SVG 等可携带脚本的类型。
 */
export function isSafeImageSrc(src: string | null | undefined): boolean {
  if (!src) return false
  const trimmed = src.trim()
  if (!trimmed) return false
  if (/^data:image\/(png|jpe?g|gif|webp);base64,/i.test(trimmed)) return true
  if (/^data:image\/svg/i.test(trimmed)) return false
  try {
    const url = new URL(trimmed, 'https://example.invalid')
    return SAFE_IMAGE_PROTOCOLS.has(url.protocol) && url.protocol !== 'data:'
  } catch {
    return false
  }
}

/** 过滤掉 HTML 片段中的可执行标签（用于源码视图预览）。 */
export function stripDangerousHtml(html: string): string {
  return html
    .replace(/<\s*(script|iframe|object|embed|link|meta|base)[\s\S]*?>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|iframe|object|embed|link|meta|base)[^>]*>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s(href|src)\s*=\s*("\s*javascript:[^"]*"|'\s*javascript:[^']*'|javascript:[^\s>]+)/gi, '')
}
