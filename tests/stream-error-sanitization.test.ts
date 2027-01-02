import { describe, expect, it } from 'vitest'
import { safeStreamError } from '@/lib/stream-error'

describe('safeStreamError', () => {
  it('hides upstream details and keeps retry hints', () => {
    const result = safeStreamError(new Error('429 rate limited https://api.provider/v1/chat key=sk-secret'))
    expect(result.message).not.toContain('sk-secret')
    expect(result.message).toContain('限流')
    expect(result.retryable).toBe(true)
  })

  it('maps auth and server failures to controlled messages', () => {
    const auth = safeStreamError(Object.assign(new Error('401 invalid key'), { status: 401 }))
    expect(auth.message).not.toContain('401')
    expect(auth.retryable).toBe(false)

    const upstream = safeStreamError(Object.assign(new Error('503 internal'), { status: 503 }))
    expect(upstream.message).not.toContain('503')
    expect(upstream.retryable).toBe(true)
  })
})
