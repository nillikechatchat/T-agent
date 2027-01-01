import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  findMany: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/db', () => ({
  db: { workflowRun: { findMany: mocks.findMany } },
}))

import { GET } from '@/app/api/workflows/runs/route'

describe('workflow runs search scoping', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.findMany.mockResolvedValue([])
  })

  it('ANDs ownership with keyword search for non-admin users', async () => {
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    await GET(new NextRequest('http://localhost/api/workflows/runs?q=secret'))
    const where = mocks.findMany.mock.calls[0][0].where
    expect(where.createdBy).toBeUndefined()
    expect(where.OR).toBeUndefined()
    expect(where.AND[0]).toEqual({ createdBy: 'u1' })
    expect(where.AND[1].OR).toEqual([
      { workflowName: { contains: 'secret' } },
      { input: { contains: 'secret' } },
      { finalOutput: { contains: 'secret' } },
    ])
  })

  it('clamps limit and keyword length', async () => {
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    await GET(new NextRequest(`http://localhost/api/workflows/runs?q=${'x'.repeat(300)}&limit=999`))
    const call = mocks.findMany.mock.calls[0][0]
    expect(call.take).toBe(50)
    expect(call.where.AND[1].OR[0]).toEqual({ workflowName: { contains: 'x'.repeat(100) } })
  })

  it('keeps global keyword search for admins', async () => {
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'admin-1', role: 'admin' })
    await GET(new NextRequest('http://localhost/api/workflows/runs?q=secret'))
    const where = mocks.findMany.mock.calls[0][0].where
    expect(where.AND).toBeUndefined()
    expect(where.OR).toHaveLength(3)
  })
})
