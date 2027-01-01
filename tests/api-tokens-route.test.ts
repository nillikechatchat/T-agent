import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  listApiTokens: vi.fn(),
  createApiToken: vi.fn(),
  revokeApiToken: vi.fn(),
  readJsonBody: vi.fn(),
  rateLimit: vi.fn(),
  recordAudit: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/api-tokens', () => ({
  listApiTokens: mocks.listApiTokens,
  createApiToken: mocks.createApiToken,
  revokeApiToken: mocks.revokeApiToken,
}))
vi.mock('@/lib/json-body', () => ({ readJsonBody: mocks.readJsonBody }))
vi.mock('@/lib/rate-limit', () => ({ rateLimit: mocks.rateLimit }))
vi.mock('@/lib/protocol-stack/audit-log', () => ({ recordAudit: mocks.recordAudit }))
vi.mock('@/lib/client-ip', () => ({ resolveClientIp: vi.fn(() => '127.0.0.1') }))

import { GET, POST } from '@/app/api/account/api-tokens/route'
import { DELETE } from '@/app/api/account/api-tokens/[id]/route'

const SESSION = { ok: true, userId: 'user-1', username: 'alice', role: 'user' }

function postRequest(body: unknown) {
  return new NextRequest('http://localhost/api/account/api-tokens', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  })
}

describe('/api/account/api-tokens', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue(SESSION)
    mocks.listApiTokens.mockResolvedValue([{ id: 'tok-1', name: '脚本', prefix: 'tagt_abc', scopes: ['read'] }])
    mocks.createApiToken.mockResolvedValue({
      ok: true,
      token: 'tagt_plain',
      tokenView: { id: 'tok-2', name: '新令牌', prefix: 'tagt_pla', scopes: ['read', 'write'], expiresAt: null },
    })
    mocks.revokeApiToken.mockResolvedValue(true)
    mocks.readJsonBody.mockResolvedValue({ ok: true, body: { name: '新令牌', scopes: ['read', 'write'] } })
    mocks.rateLimit.mockResolvedValue(null)
    mocks.recordAudit.mockResolvedValue(undefined)
  })

  it('lists tokens for the current user', async () => {
    const res = await GET(new NextRequest('http://localhost/api/account/api-tokens'))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.tokens).toHaveLength(1)
    expect(mocks.listApiTokens).toHaveBeenCalledWith('user-1')
  })

  it('creates a token and audits it', async () => {
    const res = await POST(postRequest({ name: '新令牌', scopes: ['read', 'write'] }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toMatchObject({ ok: true, token: 'tagt_plain' })
    expect(mocks.createApiToken).toHaveBeenCalledWith('user-1', { name: '新令牌', scopes: ['read', 'write'] })
    expect(mocks.recordAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'account.api_token_created',
      userId: 'user-1',
    }))
  })

  it('returns 400 when creation is rejected', async () => {
    mocks.createApiToken.mockResolvedValue({ ok: false, reason: '最多创建 10 个 API Token' })
    const res = await POST(postRequest({ name: 'x' }))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toContain('最多创建')
    expect(mocks.recordAudit).not.toHaveBeenCalled()
  })

  it('respects rate limiting and unauthenticated responses', async () => {
    mocks.rateLimit.mockResolvedValue(new Response(JSON.stringify({ error: 'limited' }), { status: 429 }))
    const limited = await POST(postRequest({ name: 'x' }))
    expect(limited.status).toBe(429)
    expect(mocks.createApiToken).not.toHaveBeenCalled()

    mocks.rateLimit.mockResolvedValue(null)
    mocks.requireSession.mockResolvedValue({
      ok: false,
      response: new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 }),
    })
    expect((await GET(new NextRequest('http://localhost/api/account/api-tokens'))).status).toBe(401)
  })

  it('revokes tokens and returns 404 for unknown ids', async () => {
    const res = await DELETE(
      new NextRequest('http://localhost/api/account/api-tokens/tok-2', { method: 'DELETE' }),
      { params: Promise.resolve({ id: 'tok-2' }) }
    )
    expect(res.status).toBe(200)
    expect(mocks.revokeApiToken).toHaveBeenCalledWith('user-1', 'tok-2')
    expect(mocks.recordAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'account.api_token_revoked',
    }))

    mocks.revokeApiToken.mockResolvedValue(false)
    const missing = await DELETE(
      new NextRequest('http://localhost/api/account/api-tokens/missing', { method: 'DELETE' }),
      { params: Promise.resolve({ id: 'missing' }) }
    )
    expect(missing.status).toBe(404)
  })
})
