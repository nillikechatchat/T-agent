import { describe, expect, it } from 'vitest'
import { NextRequest } from 'next/server'
import { readPersonalJsonBody } from '@/lib/personal-json-body'

function req(body?: string) {
  return new NextRequest('http://localhost/api/agents/a/personal/goals', {
    method: 'POST',
    ...(body === undefined ? {} : { body }),
  })
}

describe('readPersonalJsonBody', () => {
  it('returns an empty object when the body is absent', async () => {
    const parsed = await readPersonalJsonBody(req())
    expect(parsed.ok).toBe(true)
    if (parsed.ok) expect(parsed.body).toEqual({})
  })

  it('rejects malformed JSON with 400', async () => {
    const parsed = await readPersonalJsonBody(req('{'))
    expect(parsed.ok).toBe(false)
    if (!parsed.ok) expect(parsed.response.status).toBe(400)
  })

  it('rejects oversized bodies with 413', async () => {
    const parsed = await readPersonalJsonBody(req(JSON.stringify({ text: 'a'.repeat(200 * 1024) })))
    expect(parsed.ok).toBe(false)
    if (!parsed.ok) expect(parsed.response.status).toBe(413)
  })
})
