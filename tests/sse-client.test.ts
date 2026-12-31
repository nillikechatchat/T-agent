import { describe, expect, it } from 'vitest'
import { consumeSse, createSseParser, parseSseJson } from '@/lib/sse-client'

describe('sse-client', () => {
  it('parses split chunks, CRLF blocks and multi-line data', () => {
    const received: string[] = []
    const parser = createSseParser((data) => received.push(data))
    parser.push('data: {"type":"tok')
    parser.push('en","content":"a"}\r\n\r\ndata: line1\ndata: line2\n\n')
    parser.push('data: tail')
    parser.flush()

    expect(received).toEqual(['{"type":"token","content":"a"}', 'line1\nline2', 'tail'])
    expect(parseSseJson<{ type: string }>(received[0])).toEqual({ type: 'token', content: 'a' })
    expect(parseSseJson('not json')).toBeNull()
  })

  it('consumes a fetch response stream and flushes trailing events', async () => {
    const encoder = new TextEncoder()
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('data: {"type":"token","content":"he'))
        controller.enqueue(encoder.encode('llo"}\n\ndata: {"type":"done"}'))
        controller.close()
      },
    })
    const received: string[] = []
    await consumeSse(new Response(body, { status: 200 }), (data) => received.push(data))

    expect(received).toEqual(['{"type":"token","content":"hello"}', '{"type":"done"}'])
  })
})
