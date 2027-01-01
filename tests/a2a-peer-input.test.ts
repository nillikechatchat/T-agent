import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { validateA2APeerInput } from '@/lib/a2a-peer-input'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
vi.mock('@/lib/session-guard', () => sessionGuard)
vi.mock('@/lib/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/db')>()
  return {
    ...actual,
    db: { ...actual.db, a2APeer: { findMany: vi.fn(), create: vi.fn() } },
  }
})

import { GET as getPeers, POST as createPeer } from '@/app/api/a2a/peers/route'

const adminSession = { ok: true, userId: 'admin-1', role: 'admin' }
const userSession = { ok: true, userId: 'user-1', role: 'user' }

function request(body?: unknown) {
  return new NextRequest('http://localhost/api/a2a/peers', {
    method: body === undefined ? 'GET' : 'POST',
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

describe('A2A peer input validation', () => {
  it('accepts a public agent card URL', () => {
    expect(validateA2APeerInput({
      name: 'Remote', agentCardUrl: 'https://agent.example.com/.well-known/agent.json',
    }).ok).toBe(true)
  })

  it.each([
    [{ name: 'Internal', agentCardUrl: 'http://127.0.0.1:8080/agent.json' }, 'agentCardUrl 不合法或指向受限地址'],
    [{ name: 'Meta', agentCardUrl: 'http://169.254.169.254/latest/meta-data' }, 'agentCardUrl 不合法或指向受限地址'],
    [{ name: 'Bad scheme', agentCardUrl: 'file:///etc/passwd' }, 'agentCardUrl 不合法或指向受限地址'],
    [{ name: '', agentCardUrl: 'https://agent.example.com/agent.json' }, 'name 必填且不超过 120 字符'],
    [{ name: 'Remote', agentCardUrl: 'https://agent.example.com/agent.json', autoDiscover: 'yes' }, 'autoDiscover 必须是布尔值'],
    [{ name: 'Remote', agentCardUrl: 'https://agent.example.com/agent.json', role: 'admin' }, '不支持的字段: role'],
  ])('rejects unsafe payload %#', (payload, expected) => {
    const result = validateA2APeerInput(payload)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toBe(expected)
  })
})

describe('A2A peers routes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionGuard.requireSession.mockResolvedValue(adminSession)
  })

  it('requires admin on GET and POST', async () => {
    sessionGuard.requireSession.mockResolvedValue(userSession)
    expect((await getPeers(request())).status).toBe(403)
    expect((await createPeer(request({
      name: 'Remote', agentCardUrl: 'https://agent.example.com/agent.json',
    }))).status).toBe(403)
    expect(db.a2APeer.create).not.toHaveBeenCalled()
  })

  it('does not fetch SSRF URLs during auto-discovery', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const res = await createPeer(request({
      name: 'Internal', agentCardUrl: 'http://169.254.169.254/latest/meta-data', autoDiscover: true,
    }))
    expect(res.status).toBe(400)
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(db.a2APeer.create).not.toHaveBeenCalled()
    fetchSpy.mockRestore()
  })
})
