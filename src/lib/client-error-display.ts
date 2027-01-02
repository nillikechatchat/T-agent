// ====================================================
// 客户端错误展示策略
//
// 目标：生产环境不把底层异常细节（文件路径、堆栈、内部实现）
//       直接呈现给用户；仅保留可行动的受控文案与错误标识。
// ====================================================

const MAX_SAFE_MESSAGE_LENGTH = 120

export interface ClientErrorView {
  title: string
  message: string
  digest?: string
  details?: string
}

function sanitizeDetails(raw: string): string {
  return raw
    .replace(/\s+/g, ' ')
    .replace(/(?:[A-Za-z]:)?[\\/][^\s)'"]+/g, '[path]')
    .slice(0, 200)
}

function isSafeUserMessage(message: string): boolean {
  if (!message) return false
  if (message.length > MAX_SAFE_MESSAGE_LENGTH) return false
  if (/(?:\bat\s+\S+\s*\(|\bstack\b|Error:|TypeError:|ReferenceError:)/i.test(message)) return false
  if (/(?:[A-Za-z]:)?[\\/][^\s)'"]+/.test(message)) return false
  return true
}

/**
 * 生成面向用户的错误视图。
 * - 生产环境：固定文案 + digest
 * - 开发环境：保留短消息与折叠详情，便于排查
 */
export function describeClientError(
  error: Error | null | undefined,
  options: { digest?: string; fallbackMessage?: string; isDev?: boolean } = {},
): ClientErrorView {
  const isDev = options.isDev ?? process.env.NODE_ENV !== 'production'
  const fallback = options.fallbackMessage || '应用遇到了一个意外错误，请稍后重试。'
  const digest = options.digest?.slice(0, 64)
  const rawMessage = error?.message?.trim() || ''

  if (!isDev) {
    return { title: '页面出错了', message: fallback, digest }
  }

  return {
    title: '页面出错了',
    message: isSafeUserMessage(rawMessage) ? rawMessage : fallback,
    digest,
    details: rawMessage ? sanitizeDetails(rawMessage) : undefined,
  }
}
