import { describe, expect, it } from 'vitest'
import {
  generateRecoveryCodes,
  hashRecoveryCodes,
  isValidRecoveryCodeFormat,
  normalizeRecoveryCode,
  verifyRecoveryCode,
} from '@/lib/auth'

describe('recovery code normalization', () => {
  it('generates codes matching the accepted format', () => {
    const codes = generateRecoveryCodes(8)
    expect(codes).toHaveLength(8)
    for (const code of codes) {
      expect(isValidRecoveryCodeFormat(code)).toBe(true)
    }
  })

  it('accepts lowercase, spaces and dashes', async () => {
    const hashed = await hashRecoveryCodes(['ABCDEFGH'])
    const variants = [
      'ABCDEFGH',
      ' abcdefgh ',
      'abcd-efgh',
    ]
    for (const variant of variants) {
      expect(await verifyRecoveryCode(variant, hashed)).toBe(0)
    }
  })

  it('rejects malformed codes without running bcrypt', async () => {
    const hashed = await hashRecoveryCodes(['ABCDEFGH'])
    expect(normalizeRecoveryCode('short')).toBe('SHORT')
    expect(await verifyRecoveryCode('', hashed)).toBe(-1)
    expect(await verifyRecoveryCode('TOOLONGCODE', hashed)).toBe(-1)
    expect(await verifyRecoveryCode('@@@@@@@@', hashed)).toBe(-1)
    expect(await verifyRecoveryCode('null', hashed)).toBe(-1)
    expect(await verifyRecoveryCode('0BCDEFGH', hashed)).toBe(-1)
    expect(await verifyRecoveryCode('1BCDEFGH', hashed)).toBe(-1)
    expect(await verifyRecoveryCode('IBCDEFGH', hashed)).toBe(-1)
    expect(await verifyRecoveryCode('LBCDEFGH', hashed)).toBe(-1)
  })
})
