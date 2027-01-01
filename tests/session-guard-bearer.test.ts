import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  verifyApiToken: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({ getSession: mocks.getSession }))
vi.mock('@/lib/api-tokens', () => ({ verifyApiToken: mocks.verifyApiToken }))

import { requireSession, trySession } from '@/lib/session-guard'

function request(init: { method?: string; authorization?: string; cookie?: string } = {}) {
  const headers = new Headers()
  if (init.authorization) headers.set('authorization', init.authorization)
  if (init.cookie) headers.set('cookie', init.cookie)
  return new NextRequest('http://localhost/api/agents', {
    method: init.method ?? 'GET',
    headers,
  })
}

describe('session-guard bearer tokens', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getSession.mockResolvedValue(null)
    mocks.verifyApiToken.mockResolvedValue({
      userId: 'user-1',
      username: 'alice',
      role: 'user',
      tokenId: 'tok-1',
      scopes: ['read', 'write'],
      settingKey: 'api-token:hash',
    })
  })

  it('authenticates a valid bearer token without a session cookie', async () => {
    const result = await requireSession(request({ authorization: 'Bearer tagt_abc' }))
    expect(result).toMatchObject({ ok: true, userId: 'user-1', username: 'alice', role: 'user' })
    expect(mocks.verifyApiToken).toHaveBeenCalledWith('tagt_abc')
    expect(mocks.getSession).not.toHaveBeenCalled()
  })

  it('rejects invalid bearer tokens even when a valid session cookie exists', async () => {
    mocks.verifyApiToken.mockResolvedValue(null)
    mocks.getSession.mockResolvedValue({ userId: 'user-1', username: 'alice', role: 'user' })
    const result = await requireSession(request({
      authorization: 'Bearer tagt_bad',
      cookie: 't-agent-session=session-token',
    }))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.response.status).toBe(401)
    expect(mocks.getSession).not.toHaveBeenCalled()
  })

  it('blocks writes for read-only tokens', async () => {
    mocks.verifyApiToken.mockResolvedValue({
      userId: 'user-1',
      username: 'alice',
      role: 'user',
      tokenId: 'tok-1',
      scopes: ['read'],
      settingKey: 'api-token:hash',
    })
    const result = await requireSession(request({ method: 'POST', authorization: 'Bearer tagt_read' }))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.response.status).toBe(403)
    expect((await result.response.json()).code).toBe('TOKEN_READ_ONLY')

    const read = await requireSession(request({ authorization: 'Bearer tagt_read' }))
    expect(read.ok).toBe(true)
  })

  it('still blocks viewer-role writes via token', async () => {
    mocks.verifyApiToken.mockResolvedValue({
      userId: 'user-1',
      username: 'alice',
      role: 'viewer',
      tokenId: 'tok-1',
      scopes: ['read', 'write'],
      settingKey: 'api-token:hash',
    })
    const result = await requireSession(request({ method: 'POST', authorization: 'Bearer tagt_viewer' }))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.response.status).toBe(403)
  })

  it('trySession resolves bearer tokens to a session-shaped object', async () => {
    const session = await trySession(request({ authorization: 'Bearer tagt_abc' }))
    expect(session).toMatchObject({ userId: 'user-1', username: 'alice', role: 'user' })
  })
})
