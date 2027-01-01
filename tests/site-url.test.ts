import { describe, expect, it } from 'vitest'
import { getSiteUrl } from '@/lib/site-url'

describe('site url', () => {
  it('优先使用 NEXT_PUBLIC_SITE_URL 并去掉路径', () => {
    expect(getSiteUrl({ NEXT_PUBLIC_SITE_URL: 'https://agent.example.com/app?x=1' })).toBe(
      'https://agent.example.com'
    )
  })

  it('支持 SITE_URL 回退', () => {
    expect(getSiteUrl({ SITE_URL: 'http://127.0.0.1:8080' })).toBe('http://127.0.0.1:8080')
    expect(getSiteUrl({ APP_URL: 'https://app.example.com/cb' })).toBe('https://app.example.com')
  })

  it('非法或非 HTTP(S) 地址回退到本地地址', () => {
    expect(getSiteUrl({ NEXT_PUBLIC_SITE_URL: 'javascript:alert(1)' })).toBe('http://localhost:3000')
    expect(getSiteUrl({ NEXT_PUBLIC_SITE_URL: 'not a url' })).toBe('http://localhost:3000')
    expect(getSiteUrl({})).toBe('http://localhost:3000')
  })
})
