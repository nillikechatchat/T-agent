// 工具调用类 API 的共享输入边界，防止大 payload 拖垮守卫正则或触发外部系统滥用。

export const MAX_TOOL_NAME_LENGTH = 200
export const MAX_TOOL_ARGS_BYTES = 32_768
export const MAX_TOOL_ARGS_DEPTH = 8
export const MAX_TOOL_ARGS_KEYS = 200

export function isPlainToolArgs(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isBoundedToolArgs(value: unknown, maxBytes = MAX_TOOL_ARGS_BYTES): boolean {
  if (value === undefined) return true
  if (!isPlainToolArgs(value)) return false

  let keys = 0
  let bytes = 0
  const seen = new WeakSet<object>()

  const walk = (node: unknown, depth: number): boolean => {
    if (depth > MAX_TOOL_ARGS_DEPTH) return false
    if (node === null || typeof node === 'boolean' || typeof node === 'number') return true
    if (typeof node === 'string') {
      bytes += node.length * 2
      return bytes <= maxBytes
    }
    if (typeof node !== 'object') return false
    if (seen.has(node)) return false
    seen.add(node)

    if (Array.isArray(node)) {
      if (node.length > MAX_TOOL_ARGS_KEYS) return false
      for (const entry of node) {
        if (!walk(entry, depth + 1)) return false
      }
      return true
    }

    const entries = Object.entries(node as Record<string, unknown>)
    keys += entries.length
    if (keys > MAX_TOOL_ARGS_KEYS) return false
    for (const [key, entry] of entries) {
      bytes += key.length * 2
      if (bytes > maxBytes) return false
      if (!walk(entry, depth + 1)) return false
    }
    return true
  }

  return walk(value, 0)
}
