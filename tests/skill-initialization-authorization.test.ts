import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  initBuiltinSkills: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/skills', () => ({ initBuiltinSkills: mocks.initBuiltinSkills }))

import { POST } from '@/app/api/skills/initialize/route'

describe('skills initialization authorization', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.initBuiltinSkills.mockResolvedValue(undefined)
  })

  it('blocks anonymous and non-admin callers', async () => {
    mocks.requireSession.mockResolvedValue({ ok: false, response: new Response('', { status: 401 }) })
    expect((await POST(new NextRequest('http://localhost/api/skills/initialize', { method: 'POST' }))).status).toBe(401)

    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    expect((await POST(new NextRequest('http://localhost/api/skills/initialize', { method: 'POST' }))).status).toBe(403)
    expect(mocks.initBuiltinSkills).not.toHaveBeenCalled()
  })

  it('allows admins to initialize builtin skills', async () => {
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'admin-1', role: 'admin' })
    expect((await POST(new NextRequest('http://localhost/api/skills/initialize', { method: 'POST' }))).status).toBe(200)
    expect(mocks.initBuiltinSkills).toHaveBeenCalledTimes(1)
  })
})
