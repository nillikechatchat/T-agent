import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  findUnique: vi.fn(),
  update: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/db', () => ({
  db: { telemetryExportJob: { findUnique: mocks.findUnique, update: mocks.update } },
}))

import { POST } from '@/app/api/analytics/exports/route'

const request = (body: unknown) => new NextRequest('http://localhost/api/analytics/exports', {
  method: 'POST',
  body: JSON.stringify(body),
  headers: { 'Content-Type': 'application/json' },
})

describe('POST /api/analytics/exports retry', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'admin-1', role: 'admin' })
    mocks.update.mockResolvedValue({ id: 'job-1', status: 'pending' })
  })

  it('validates id type', async () => {
    expect((await POST(request({ id: 123 }))).status).toBe(400)
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('rejects requeuing processing or completed jobs', async () => {
    mocks.findUnique.mockResolvedValue({ id: 'job-1', status: 'processing' })
    expect((await POST(request({ id: 'job-1' }))).status).toBe(409)
    mocks.findUnique.mockResolvedValue({ id: 'job-1', status: 'completed' })
    expect((await POST(request({ id: 'job-1' }))).status).toBe(409)
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('requeues dead letter jobs with a conditional update', async () => {
    mocks.findUnique.mockResolvedValue({ id: 'job-1', status: 'dead_letter' })
    const res = await POST(request({ id: 'job-1' }))
    expect(res.status).toBe(200)
    expect(mocks.update).toHaveBeenCalledWith({
      where: { id: 'job-1', status: 'dead_letter' },
      data: { status: 'pending', attempts: 0, nextAttemptAt: expect.any(Date), errorSummary: '' },
    })
  })
})
