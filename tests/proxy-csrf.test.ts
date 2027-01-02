import { describe, it, expect } from 'vitest'
import { NextRequest } from 'next/server'
import { proxy } from '@/proxy'

const SESSION_COOKIE = 't-agent-session=sess-token'
const CSRF_COOKIE = 't-agent-csrf=csrf-token'

function request(
  path: string,
  init: { method?: string; cookies?: string; csrfHeader?: string; authorization?: string } = {}
) {
  const headers = new Headers()
  const cookies = init.cookies ?? SESSION_COOKIE
  if (cookies) headers.set('cookie', cookies)
  if (init.csrfHeader) headers.set('x-csrf-token', init.csrfHeader)
  if (init.authorization) headers.set('authorization', init.authorization)
  return new NextRequest(`http://localhost${path}`, {
    method: init.method ?? 'GET',
    headers,
  })
}

describe('proxy 路由分层', () => {
  it('公开路径无需登录', () => {
    expect(proxy(request('/welcome', { cookies: '' })).status).toBe(200)
    expect(proxy(request('/login', { cookies: '' })).status).toBe(200)
    expect(proxy(request('/api/account/download/file?token=x', { cookies: '' })).status).toBe(200)
    expect(proxy(request('/robots.txt', { cookies: '' })).status).toBe(200)
    expect(proxy(request('/sitemap.xml', { cookies: '' })).status).toBe(200)
    expect(proxy(request('/manifest.webmanifest', { cookies: '' })).status).toBe(200)
    expect(proxy(request('/sw.js', { cookies: '' })).status).toBe(200)
    expect(proxy(request('/api/health', { cookies: '' })).status).toBe(200)
    expect(proxy(request('/api/openapi.json', { cookies: '' })).status).toBe(401)
    expect(proxy(request('/api/api-docs', { cookies: '' })).status).toBe(401)
  })

  it('API 缺少 session cookie 返回 401', () => {
    const res = proxy(request('/api/agents', { cookies: '' }))
    expect(res.status).toBe(401)
  })

  it('携带 Bearer token 的 API 请求无需 session cookie 与 CSRF', () => {
    const get = proxy(request('/api/agents', { cookies: '', authorization: 'Bearer tagt_abc' }))
    expect(get.status).toBe(200)
    const post = proxy(request('/api/agents', {
      method: 'POST',
      cookies: '',
      authorization: 'Bearer tagt_abc',
    }))
    expect(post.status).toBe(200)
  })

  it('页面缺少 session cookie 重定向到公开落地页', () => {
    const res = proxy(request('/', { cookies: '' }))
    expect(res.status).toBe(307)
    const location = res.headers.get('location') || ''
    expect(location).toContain('/welcome')
    expect(location).not.toContain('from=')
  })

  it('深层链接缺少 session cookie 时落地页携带来源', () => {
    const res = proxy(request('/?view=settings', { cookies: '' }))
    const location = res.headers.get('location') || ''
    expect(location).toContain('/welcome')
    expect(location).toContain('from=%2F%3Fview%3Dsettings')
  })

  it('外部回调入口不要求 session（自带签名/密钥鉴权）', () => {
    for (const path of [
      '/api/matrix/incoming',
      '/api/a2a/tasks',
      '/api/a2a/tasks/task-1',
      '/api/a2a/agent.json',
      '/api/agents/a1/personal/webhooks/receive',
    ]) {
      expect(proxy(request(path, { method: 'POST', cookies: '' })).status).toBe(200)
    }
  })

  it('登录前流程不要求 session，也不要求 CSRF', () => {
    for (const path of [
      '/api/auth/login',
      '/api/auth/otp',
      '/api/auth/otp/recover',
      '/api/auth/status',
    ]) {
      expect(proxy(request(path, { method: 'POST', cookies: '' })).status).toBe(200)
    }
  })
})

describe('proxy CSRF 强制校验', () => {
  const write = { method: 'POST' }

  it('缺少 CSRF header 时拒绝写操作（不再放行）', () => {
    const res = proxy(request('/api/agents', write))
    expect(res.status).toBe(403)
    expect(res.headers.get('content-type')).toContain('application/json')
  })

  it('header 与 cookie 不一致时拒绝', () => {
    const res = proxy(request('/api/agents', {
      ...write,
      cookies: `${SESSION_COOKIE}; ${CSRF_COOKIE}`,
      csrfHeader: 'other-token',
    }))
    expect(res.status).toBe(403)
  })

  it('header 与 cookie 一致时放行', () => {
    const res = proxy(request('/api/agents', {
      ...write,
      cookies: `${SESSION_COOKIE}; ${CSRF_COOKIE}`,
      csrfHeader: 'csrf-token',
    }))
    expect(res.status).toBe(200)
  })

  it('缺失 CSRF cookie 时下发新 token 以便前端重试', () => {
    const res = proxy(request('/api/agents', write))
    expect(res.status).toBe(403)
    expect(res.headers.get('set-cookie')).toContain('t-agent-csrf=')
  })

  it('读操作不校验 CSRF', () => {
    expect(proxy(request('/api/agents')).status).toBe(200)
  })

  it('SSE 流式端点豁免 CSRF', () => {
    expect(proxy(request('/api/conversations/c1/messages/stream', write)).status).toBe(200)
  })

  it('已登录的 OTP 管理路由仍受 CSRF 保护（不被前缀豁免）', () => {
    for (const path of ['/api/auth/otp/setup', '/api/auth/otp/enable', '/api/auth/otp/disable']) {
      expect(proxy(request(path, write)).status).toBe(403)
    }
  })

  it('修改密码路由受 CSRF 保护', () => {
    expect(proxy(request('/api/auth/change-password', write)).status).toBe(403)
  })
})
