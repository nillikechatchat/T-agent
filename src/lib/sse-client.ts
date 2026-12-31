// 统一 SSE 客户端消费器：单聊 / 群聊 / Personal 任务流共用，避免重复的缓冲与分帧逻辑。

function extractData(block: string): string {
  return block
    .split(/\r?\n/)
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trimStart())
    .join('\n')
}

export function createSseParser(onData: (data: string) => void) {
  let buffer = ''
  const emit = (block: string) => {
    const data = extractData(block)
    if (data) onData(data)
  }
  return {
    push(chunk: string) {
      buffer += chunk
      const blocks = buffer.split(/\r?\n\r?\n/)
      buffer = blocks.pop() ?? ''
      for (const block of blocks) emit(block)
    },
    flush() {
      if (!buffer.trim()) return
      emit(buffer)
      buffer = ''
    },
  }
}

export async function consumeSse(
  response: Response,
  onData: (data: string) => void,
  options: { signal?: AbortSignal } = {}
): Promise<void> {
  if (!response.body) throw new Error('响应无 body')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  const parser = createSseParser(onData)
  try {
    while (true) {
      if (options.signal?.aborted) break
      const { done, value } = await reader.read()
      if (done) break
      parser.push(decoder.decode(value, { stream: true }))
    }
  } finally {
    parser.flush()
    reader.releaseLock()
  }
}

export function parseSseJson<T>(data: string): T | null {
  try {
    return JSON.parse(data) as T
  } catch {
    return null
  }
}
