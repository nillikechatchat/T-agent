import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  updateRoute: vi.fn(),
  settingUpsert: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/protocol-stack/route-engine', () => ({
  addRoute: vi.fn(),
  listRoutes: vi.fn(async () => []),
  updateRoute: mocks.updateRoute,
  deleteRoute: vi.fn(),
  getRoutingLoadAnalytics: vi.fn(async () => null),
}))
vi.mock('@/lib/db', () => ({
  db: { setting: { upsert: mocks.settingUpsert } },
}))

import { PATCH, PUT } from '@/app/api/model-routes/route'

const request = (method: string, body: unknown) => new NextRequest('http://localhost/api/model-routes', {
  method,
  body: JSON.stringify(body),
  headers: { 'Content-Type': 'application/json' },
})

describe('model routes validation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'admin-1', role: 'admin' })
    mocks.updateRoute.mockResolvedValue({ id: 'r1' })
    mocks.settingUpsert.mockResolvedValue({})
  })

  it('rejects unknown fields and invalid values on PATCH', async () => {
    expect((await PATCH(request('PATCH', { id: 'r1', createdBy: 'hacker' }))).status).toBe(400)
    expect((await PATCH(request('PATCH', { id: 'r1', priority: 'high' }))).status).toBe(400)
    expect((await PATCH(request('PATCH', { id: 'r1', taskType: 'unknown' }))).status).toBe(400)
    expect((await PATCH(request('PATCH', { id: 123, priority: 1 }))).status).toBe(400)
    expect(mocks.updateRoute).not.toHaveBeenCalled()
  })

  it('accepts valid field updates', async () => {
    const res = await PATCH(request('PATCH', { id: 'r1', priority: 5, taskType: 'code', temperature: 0.2 }))
    expect(res.status).toBe(200)
    expect(mocks.updateRoute).toHaveBeenCalledWith('r1', { priority: 5, taskType: 'code', temperature: 0.2 })
  })

  it('validates global load-balance strategy type', async () => {
    expect((await PUT(request('PUT', { strategy: 42 }))).status).toBe(400)
    expect(mocks.settingUpsert).not.toHaveBeenCalled()
    expect((await PUT(request('PUT', { strategy: 'cost_first' }))).status).toBe(200)
    expect(mocks.settingUpsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ value: 'cost_first' }),
    }))
  })
})
