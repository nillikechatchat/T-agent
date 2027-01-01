import { afterEach, describe, expect, it } from 'vitest'
import { signDownloadToken, verifyDownloadToken } from '@/lib/download-token'

describe('download token', () => {
  const originalEnv = process.env

  afterEach(() => {
    process.env = originalEnv
  })

  it('signs and verifies a token for the expected purpose', () => {
    const now = 1_800_000_000_000
    const token = signDownloadToken('account-export', 'u1-verify', now)
    expect(verifyDownloadToken('account-export', token, now + 1000)).toBe('u1-verify')
  })

  it('allows a download token to be used only once', () => {
    const now = 1_800_000_000_000
    const token = signDownloadToken('account-export', 'u1-once', now)
    expect(verifyDownloadToken('account-export', token, now + 1000)).toBe('u1-once')
    expect(verifyDownloadToken('account-export', token, now + 1001)).toBeNull()
  })

  it('rejects expired tokens, wrong purpose and tampering', () => {
    const now = 1_800_000_000_000
    const token = signDownloadToken('account-export', 'u1-tamper', now)
    expect(verifyDownloadToken('account-export', token, now + 300_001)).toBeNull()
    expect(verifyDownloadToken('other-purpose', token, now)).toBeNull()
    expect(verifyDownloadToken('account-export', 'garbage', now)).toBeNull()
    const tampered = `${token.slice(0, -2)}${token.endsWith('AA') ? 'BB' : 'AA'}`
    expect(verifyDownloadToken('account-export', tampered, now)).toBeNull()
  })

  it('requires a safe encryption key in production', () => {
    process.env = { ...originalEnv, NODE_ENV: 'production', ENCRYPTION_KEY: 'change-this-to-a-random-secret' }
    expect(() => signDownloadToken('account-export', 'u1')).toThrow(/ENCRYPTION_KEY/)

    process.env = { ...originalEnv, NODE_ENV: 'production', ENCRYPTION_KEY: '9f4e2a8c7b1d6e0a5c3f8b2d7e1a4c9f' }
    const now = 1_800_000_000_000
    const token = signDownloadToken('account-export', 'u1', now)
    expect(verifyDownloadToken('account-export', token, now + 1000)).toBe('u1')
  })
})
