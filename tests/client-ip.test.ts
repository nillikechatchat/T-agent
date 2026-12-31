import { describe, it, expect, afterEach } from 'vitest'
import { resolveClientIp } from '@/lib/client-ip'

function req(headers: Record<string, string>, ip?: string) {
  return { headers: new Headers(headers), ip }
}

describe('resolveClientIp', () => {
  const original = process.env.TRUST_PROXY
  afterEach(() => {
    if (original === undefined) delete process.env.TRUST_PROXY
    else process.env.TRUST_PROXY = original
  })

  it('默认不信任 X-Forwarded-For（防伪造绕过限流）', () => {
    delete process.env.TRUST_PROXY
    expect(resolveClientIp(req({ 'x-forwarded-for': '1.2.3.4' }, '10.0.0.5'))).toBe('10.0.0.5')
  })

  it('无连接 IP 时回退到固定桶，避免每次换伪造 IP 绕过限流', () => {
    delete process.env.TRUST_PROXY
    expect(resolveClientIp(req({ 'x-forwarded-for': '1.2.3.4' }))).toBe('unknown')
    expect(resolveClientIp(req({ 'x-real-ip': '9.9.9.9' }), 'anon')).toBe('anon')
  })

  it('TRUST_PROXY=true 时采信代理头', () => {
    process.env.TRUST_PROXY = 'true'
    expect(resolveClientIp(req({ 'x-forwarded-for': '1.2.3.4, 10.0.0.1' }, '10.0.0.5'))).toBe('10.0.0.1')
  })

  it('TRUST_PROXY 指定跳数时取倒数第 N 段', () => {
    process.env.TRUST_PROXY = '2'
    expect(
      resolveClientIp(req({ 'x-forwarded-for': '1.2.3.4, 10.0.0.1, 10.0.0.2' }, '10.0.0.5'))
    ).toBe('10.0.0.1')
  })

  it('代理头缺失时回退到 X-Real-IP', () => {
    process.env.TRUST_PROXY = 'true'
    expect(resolveClientIp(req({ 'x-real-ip': ' 8.8.8.8 ' }, '10.0.0.5'))).toBe('8.8.8.8')
  })
})
