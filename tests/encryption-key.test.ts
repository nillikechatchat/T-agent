import { afterEach, describe, expect, it } from 'vitest'
import { isEncryptionKeySafe } from '@/lib/crypto'

describe('production encryption key guard', () => {
  const originalEnv = process.env

  afterEach(() => {
    process.env = originalEnv
  })

  it('rejects missing, short and placeholder keys', () => {
    expect(isEncryptionKeySafe(undefined)).toBe(false)
    expect(isEncryptionKeySafe('')).toBe(false)
    expect(isEncryptionKeySafe('short-key')).toBe(false)
    expect(isEncryptionKeySafe('change-this-to-a-random-secret')).toBe(false)
    expect(isEncryptionKeySafe('t-agent-default-key-change-in-production')).toBe(false)
    expect(isEncryptionKeySafe('t-agent-login-challenge-dev-secret')).toBe(false)
    expect(isEncryptionKeySafe('t-agent-download-dev-key')).toBe(false)
    expect(isEncryptionKeySafe('replace-with-a-random-96-char-hex-string-0123456789abcdef0123456789abcdef')).toBe(false)
  })

  it('accepts a sufficiently long random key', () => {
    expect(isEncryptionKeySafe('9f4e2a8c7b1d6e0a5c3f8b2d7e1a4c9f')).toBe(true)
  })
})
