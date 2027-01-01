import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
const bridge = vi.hoisted(() => ({ callBridge: vi.fn() }))

vi.mock('@/lib/session-guard', () => sessionGuard)
vi.mock('@/lib/matrix-proxy', () => bridge)

import { POST as login } from '@/app/api/matrix/login/route'
import { POST as register } from '@/app/api/matrix/register/route'

const userSession = { ok: true, userId: 'user-1', role: 'user' }

function request(path: string, body: unknown) {
  return new NextRequest(`http://localhost${path}`, {
    method: 'POST',
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

describe('Matrix input validation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionGuard.requireSession.mockResolvedValue(userSession)
  })

  it('accepts public homeserver login', async () => {
    bridge.callBridge.mockResolvedValue({ ok: true, userId: '@u:matrix.org' })
    const res = await login(request('/api/matrix/login', {
      homeserver: 'https://matrix.org', accessToken: 'token',
    }))
    expect(res.status).toBe(200)
    expect(bridge.callBridge).toHaveBeenCalled()
  })

  it('blocks cloud metadata homeserver on login and register', async () => {
    const loginRes = await login(request('/api/matrix/login', {
      homeserver: 'http://169.254.169.254', accessToken: 'token',
    }))
    expect(loginRes.status).toBe(400)
    const registerRes = await register(request('/api/matrix/register', {
      username: 'bot', password: 'secret', homeserver: 'http://169.254.169.254',
    }))
    expect(registerRes.status).toBe(400)
    expect(bridge.callBridge).not.toHaveBeenCalled()
  })

  it('rejects malformed JSON and unknown fields', async () => {
    expect((await login(request('/api/matrix/login', '{bad'))).status).toBe(400)
    expect((await register(request('/api/matrix/register', {
      username: 'bot', password: 'secret', isAdmin: true,
    }))).status).toBe(400)
    expect(bridge.callBridge).not.toHaveBeenCalled()
  })
})
