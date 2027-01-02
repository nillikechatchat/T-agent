import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  getMetrics: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/metrics', () => ({ getMetrics: mocks.getMetrics }))
vi.mock('@/lib/api-response-metrics', () => ({ withApiMetrics: (_req: unknown, res: unknown) => res }))

import { GET } from '@/app/api/metrics/route'

describe('/api/metrics authorization', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getMetrics.mockReturnValue({
      requestCount: 10,
      pathCounts: { '/api/conversations/secret': 3 },
      llmModelCounts: { 'model-a': 5 },
    })
  })

  it('restricts platform metrics to admins', async () => {
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    const res = await GET(new NextRequest('http://localhost/api/metrics'))
    expect(res.status).toBe(403)
    expect(mocks.getMetrics).not.toHaveBeenCalled()
  })

  it('returns metrics for admins', async () => {
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'admin-1', role: 'admin' })
    const res = await GET(new NextRequest('http://localhost/api/metrics'))
    expect(res.status).toBe(200)
    expect((await res.json()).requestCount).toBe(10)
  })
})
