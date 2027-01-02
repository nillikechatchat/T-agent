import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({ requireSession: vi.fn() }))
vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))

import { GET as getOpenApi } from '@/app/api/openapi.json/route'
import { GET as getDocs } from '@/app/api/api-docs/route'

describe('API documentation authorization', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('blocks anonymous and non-admin access to API specs and docs', async () => {
    mocks.requireSession.mockResolvedValue({ ok: false, response: new Response('unauthorized', { status: 401 }) })
    expect((await getOpenApi(new NextRequest('http://localhost/api/openapi.json'))).status).toBe(401)
    expect((await getDocs(new NextRequest('http://localhost/api/api-docs'))).status).toBe(401)

    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    expect((await getOpenApi(new NextRequest('http://localhost/api/openapi.json'))).status).toBe(403)
    expect((await getDocs(new NextRequest('http://localhost/api/api-docs'))).status).toBe(403)
  })

  it('allows admins to access API docs', async () => {
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'admin-1', role: 'admin' })
    expect((await getOpenApi(new NextRequest('http://localhost/api/openapi.json'))).status).toBe(200)
    expect((await getDocs(new NextRequest('http://localhost/api/api-docs'))).status).toBe(200)
  })
})
