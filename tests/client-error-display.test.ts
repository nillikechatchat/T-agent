import { describe, expect, it } from 'vitest'
import { describeClientError } from '@/lib/client-error-display'

describe('client error display', () => {
  it('hides raw messages in production while keeping digest', () => {
    const view = describeClientError(new Error('ENOENT: open D:\\secret\\file.ts'), {
      digest: 'abc123',
      isDev: false,
    })
    expect(view.message).not.toContain('D:\\secret')
    expect(view.message).not.toContain('ENOENT')
    expect(view.details).toBeUndefined()
    expect(view.digest).toBe('abc123')
  })

  it('keeps short user-facing messages in development', () => {
    const view = describeClientError(new Error('网络连接超时'), { isDev: true })
    expect(view.message).toBe('网络连接超时')
    expect(view.details).toBe('网络连接超时')
  })

  it('sanitizes paths and stack traces in development details', () => {
    const view = describeClientError(
      new Error('TypeError: x is not a function at /home/app/src/index.ts:10'),
      { isDev: true },
    )
    expect(view.message).not.toContain('TypeError')
    expect(view.details).not.toContain('/home/app')
    expect(view.details).toContain('[path]')
  })
})
