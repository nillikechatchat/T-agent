import { describe, expect, it } from 'vitest'
import { signDownloadToken, verifyDownloadToken } from '@/lib/download-token'

describe('download token', () => {
  it('signs and verifies a token for the expected purpose', () => {
    const now = 1_800_000_000_000
    const token = signDownloadToken('account-export', 'u1', now)
    expect(verifyDownloadToken('account-export', token, now + 1000)).toBe('u1')
  })

  it('rejects expired tokens, wrong purpose and tampering', () => {
    const now = 1_800_000_000_000
    const token = signDownloadToken('account-export', 'u1', now)
    expect(verifyDownloadToken('account-export', token, now + 300_001)).toBeNull()
    expect(verifyDownloadToken('other-purpose', token, now)).toBeNull()
    expect(verifyDownloadToken('account-export', 'garbage', now)).toBeNull()
    const tampered = `${token.slice(0, -2)}${token.endsWith('AA') ? 'BB' : 'AA'}`
    expect(verifyDownloadToken('account-export', tampered, now)).toBeNull()
  })
})
