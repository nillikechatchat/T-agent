import { describe, it, expect } from 'vitest'
import { encryptApiKey, decryptApiKey, isEncrypted } from '@/lib/security'

describe('security API Key 加密', () => {
  it('加密后应能正确解密', () => {
    const original = 'sk-test-api-key-12345'
    const encrypted = encryptApiKey(original)
    expect(encrypted).not.toBe(original)
    expect(decryptApiKey(encrypted)).toBe(original)
  })

  it('加密结果应被 isEncrypted 识别', () => {
    const encrypted = encryptApiKey('test-key')
    expect(isEncrypted(encrypted)).toBe(true)
  })

  it('未加密的值不应被 isEncrypted 识别', () => {
    expect(isEncrypted('plain-text-key')).toBe(false)
    expect(isEncrypted('')).toBe(false)
  })

  it('不同明文应产生不同密文', () => {
    const enc1 = encryptApiKey('key-1')
    const enc2 = encryptApiKey('key-2')
    expect(enc1).not.toBe(enc2)
  })

  it('格式错误的密文应返回原文', () => {
    expect(decryptApiKey('not-encrypted')).toBe('not-encrypted')
    expect(decryptApiKey('invalid:format:extra:parts')).toBe('invalid:format:extra:parts')
  })

  it('重复加解密应复用派生密钥且保持随机 IV', () => {
    const first = encryptApiKey('sk-cache-check')
    const second = encryptApiKey('sk-cache-check')
    expect(first).not.toBe(second)
    expect(decryptApiKey(first)).toBe('sk-cache-check')
    expect(decryptApiKey(second)).toBe('sk-cache-check')
  })
})
