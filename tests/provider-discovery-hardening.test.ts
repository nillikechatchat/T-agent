import { afterEach, describe, expect, it, vi } from 'vitest'
import { discoverRemoteModels, parseRemoteModelsPayload } from '@/lib/provider-discovery'

describe('provider discovery hardening', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('sanitizes and truncates upstream error text', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      `{"message":"secret"}\u0000${'x'.repeat(1000)}`,
      { status: 500, headers: { 'content-type': 'application/json' } },
    )))
    const result = await discoverRemoteModels({ baseUrl: 'https://api.example.com/v1' })
    expect(result.ok).toBe(false)
    expect(result.error).not.toContain('\u0000')
    expect(result.error!.length).toBeLessThanOrEqual(200)
  })

  it('rejects oversized error bodies without echoing content', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      'x'.repeat(1_100_000),
      { status: 502 },
    )))
    const result = await discoverRemoteModels({ baseUrl: 'https://api.example.com/v1' })
    expect(result.ok).toBe(false)
    expect(result.error).not.toContain('xxx')
  })

  it('caps parsed model fields to a bounded array', () => {
    const payload = {
      data: Array.from({ length: 5000 }, (_, i) => ({ id: `m${i}`, owned_by: 'test' })),
    }
    const models = parseRemoteModelsPayload(payload)
    expect(models.length).toBeLessThanOrEqual(1000)
  })
})
