import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  requireAgentAccess: vi.fn(),
  approveEvolutionRelease: vi.fn(),
  rejectEvolutionRelease: vi.fn(),
  rollbackEvolutionRelease: vi.fn(),
  findUnique: vi.fn(),
  findFirst: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/agent-access', () => ({ requireAgentAccess: mocks.requireAgentAccess }))
vi.mock('@/lib/db', () => ({
  db: {
    evolutionRelease: { findUnique: mocks.findUnique },
    agentVersion: { findFirst: mocks.findFirst },
  },
}))
vi.mock('@/lib/evolution/release-controller', () => ({
  approveEvolutionRelease: mocks.approveEvolutionRelease,
  rejectEvolutionRelease: mocks.rejectEvolutionRelease,
  rollbackEvolutionRelease: mocks.rollbackEvolutionRelease,
}))

import { POST as approve } from '@/app/api/evolution-releases/[id]/approve/route'
import { POST as reject } from '@/app/api/evolution-releases/[id]/reject/route'
import { POST as rollback } from '@/app/api/evolution-releases/[id]/rollback/route'

const context = { params: Promise.resolve({ id: 'rel-1' }) }

function request(body: unknown): Request {
  return new Request('http://localhost/api/evolution-releases/rel-1/approve', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

describe('evolution release note bounds', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'admin-1', role: 'admin' })
    mocks.requireAgentAccess.mockResolvedValue(true)
    mocks.findUnique.mockResolvedValue({
      agentId: 'agent-1',
      status: 'published',
      publishedVersion: 3,
    })
    mocks.findFirst.mockResolvedValue({ version: 2 })
  })

  it.each([
    ['approve', approve, mocks.approveEvolutionRelease],
    ['reject', reject, mocks.rejectEvolutionRelease],
    ['rollback', rollback, mocks.rollbackEvolutionRelease],
  ])('rejects oversized note on %s', async (_name, handler, controller) => {
    const response = await handler(request({ note: 'x'.repeat(501) }) as any, context)
    expect(response.status).toBe(400)
    expect(controller).not.toHaveBeenCalled()
  })

  it('rejects non-string note on approve', async () => {
    const response = await approve(request({ note: 123 }) as any, context)
    expect(response.status).toBe(400)
    expect(mocks.approveEvolutionRelease).not.toHaveBeenCalled()
  })

  it('accepts bounded note on approve', async () => {
    mocks.approveEvolutionRelease.mockResolvedValue({ id: 'rel-1', status: 'published' })
    const response = await approve(request({ note: 'ok' }) as any, context)
    expect(response.status).toBe(200)
    expect(mocks.approveEvolutionRelease).toHaveBeenCalledWith('agent-1', 'rel-1', 'admin-1', 'ok')
  })
})
