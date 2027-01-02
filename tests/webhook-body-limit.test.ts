import { describe, expect, it } from 'vitest'
import { MAX_WEBHOOK_BODY_BYTES, readWebhookBody } from '@/lib/webhook-body'

describe('webhook body size limits', () => {
  it('reads normal payloads', async () => {
    const req = new Request('http://localhost/webhook', {
      method: 'POST',
      body: '{"event":"ok"}',
    })
    const result = await readWebhookBody(req)
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.payload).toBe('{"event":"ok"}')
  })

  it('rejects oversized declared and streamed payloads with 413', async () => {
    const declared = new Request('http://localhost/webhook', {
      method: 'POST',
      headers: { 'content-length': String(MAX_WEBHOOK_BODY_BYTES + 1) },
      body: 'x',
    })
    expect((await readWebhookBody(declared)).ok).toBe(false)

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(MAX_WEBHOOK_BODY_BYTES + 1))
        controller.close()
      },
    })
    const chunked = new Request('http://localhost/webhook', {
      method: 'POST',
      body: stream,
      duplex: 'half',
    } as RequestInit)
    const result = await readWebhookBody(chunked)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.response.status).toBe(413)
  })
})
