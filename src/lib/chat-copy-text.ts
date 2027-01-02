// 消息复制文本处理：去掉内部渲染标记，保持可粘贴的 Markdown。

/**
 * 生成用户可见、可直接粘贴的纯文本版本。
 * - 去掉内部扩展代码块（chart/a2ui/mermaid）的围栏，只保留其内容
 * - 压缩连续空行
 * - 截断超长内容，避免复制时卡顿
 */
export function toCopyableText(content: string, maxLength = 100_000): string {
  if (!content) return ''
  const normalized = content
    .replace(/```(?:a2ui|chart|mermaid|csv|tsv|json|diff|patch)\s*\n([\s\S]*?)```/g, (_match, body: string) => body.trim())
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return normalized.length > maxLength ? `${normalized.slice(0, maxLength)}\n…` : normalized
}

/** 复制内容是否包含可渲染的富媒体块，用于给用户提示。 */
export function hasRichBlocks(content: string): boolean {
  return /```(?:a2ui|chart|mermaid|html|svg|csv|tsv|json|diff|patch)\b/.test(content)
}
