import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
const metrics = vi.hoisted(() => ({ performHealthCheck: vi.fn() }))

vi.mock('@/lib/session-guard', () => sessionGuard)
vi.mock('@/lib/metrics', () => metrics)

import { GET as healthGet } from '@/app/api/health/route'

function request(path: string) {
  return new NextRequest(`http://localhost${path}`)
}

describe('GET /api/health', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    metrics.performHealthCheck.mockResolvedValue({
      status: 'unhealthy',
      checks: {
        database: { status: 'down', error: 'SQLITE_CANTOPEN: /secret/db/custom.db' },
        memory: { status: 'up', usedMB: 123 },
        uptime: { status: 'up', seconds: 60 },
      },
      version: '1.0.0',
      timestamp: '2027-01-01T00:00:00.000Z',
    })
  })

  it('hides database error details from public probes', async () => {
    const res = await healthGet(request('/api/health'))
    expect(res.status).toBe(503)
    const body = await res.json()
    expect(body.status).toBe('unhealthy')
    expect(body.checks.database.status).toBe('down')
    expect(body.checks.database.error).toBeUndefined()
    expect(JSON.stringify(body)).not.toContain('/secret')
  })

  it('reveals diagnostics only to admins requesting detail=1', async () => {
    sessionGuard.requireSession.mockResolvedValue({ ok: true, userId: 'admin-1', role: 'admin' })
    const res = await healthGet(request('/api/health?detail=1'))
    expect(res.status).toBe(503)
    const body = await res.json()
    expect(body.checks.database.error).toContain('/secret/db/custom.db')
  })

  it('does not reveal diagnostics to regular users with detail=1', async () => {
    sessionGuard.requireSession.mockResolvedValue({
      ok: false,
      response: new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 }),
    })
    const res = await healthGet(request('/api/health?detail=1'))
    const body = await res.json()
    expect(body.checks.database.error).toBeUndefined()
  })

  it('does not leak exception messages on unexpected failure', async () => {
    metrics.performHealthCheck.mockRejectedValue(new Error('secret stack detail'))
    const res = await healthGet(request('/api/health'))
    expect(res.status).toBe(503)
    expect((await res.json()).error).not.toContain('secret')
  })
})
