import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  listKnowledge: vi.fn(),
  getTraceAnalytics: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/knowledge', () => ({ listKnowledge: mocks.listKnowledge }))
vi.mock('@/lib/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}))
vi.mock('@/lib/observability-service', () => ({
  getTraceAnalytics: mocks.getTraceAnalytics,
  getTraceDetail: vi.fn(),
  ALLOWED_TRACE_FILTERS: [],
  validateTraceFilters: () => [],
}))

import { GET as listKnowledgeRoute } from '@/app/api/knowledge/route'
import { GET as tracesRoute } from '@/app/api/analytics/traces/route'

describe('list endpoint pagination bounds', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'user-1', role: 'user' })
    mocks.listKnowledge.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 100 })
    mocks.getTraceAnalytics.mockResolvedValue({ traces: [], metrics: {}, queueHealth: [] })
  })

  it('clamps knowledge pageSize and page', async () => {
    const res = await listKnowledgeRoute(new NextRequest('http://localhost/api/knowledge?page=-3&pageSize=9999'))
    expect(res.status).toBe(200)
    expect(mocks.listKnowledge).toHaveBeenCalledWith(expect.objectContaining({
      page: 1,
      pageSize: 100,
    }))
  })

  it('clamps trace page and pageSize', async () => {
    const res = await tracesRoute(new NextRequest('http://localhost/api/analytics/traces?page=0&pageSize=100000'))
    expect(res.status).toBe(200)
    expect(mocks.getTraceAnalytics).toHaveBeenCalledWith(expect.objectContaining({
      page: 1,
      pageSize: 100,
    }), expect.anything())
  })
})
