import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
const agentAccess = vi.hoisted(() => ({ requireAgentWriteAccess: vi.fn() }))
const review = vi.hoisted(() => ({ reviewPersonalCandidate: vi.fn() }))

vi.mock('@/lib/session-guard', () => sessionGuard)
vi.mock('@/lib/agent-access', () => agentAccess)
vi.mock('@/lib/personal-candidate-review', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/personal-candidate-review')>()
  return { ...actual, reviewPersonalCandidate: review.reviewPersonalCandidate }
})

import { POST as reviewCandidateRoute } from '@/app/api/agents/[id]/personal/insights/candidates/[candidateId]/route'

function request(body: unknown) {
  return new NextRequest('http://localhost/api/agents/agent-1/personal/insights/candidates/cand-1', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

function params() {
  return { params: Promise.resolve({ id: 'agent-1', candidateId: 'cand-1' }) }
}

describe('personal candidate review route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionGuard.requireSession.mockResolvedValue({ ok: true, userId: 'user-1' })
    agentAccess.requireAgentWriteAccess.mockResolvedValue(true)
    review.reviewPersonalCandidate.mockResolvedValue({
      ok: true, action: 'accept', evaluationCaseId: 'case-1', datasetVersion: 4, advanced: true,
    })
  })

  it('rejects anonymous requests', async () => {
    sessionGuard.requireSession.mockResolvedValue({
      ok: false,
      response: new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 }),
    })
    const response = await reviewCandidateRoute(request({ action: 'accept' }), params())
    expect(response.status).toBe(401)
    expect(review.reviewPersonalCandidate).not.toHaveBeenCalled()
  })

  it('requires agent write access', async () => {
    agentAccess.requireAgentWriteAccess.mockResolvedValue(false)
    const response = await reviewCandidateRoute(request({ action: 'accept' }), params())
    expect(response.status).toBe(403)
    expect(review.reviewPersonalCandidate).not.toHaveBeenCalled()
  })

  it('rejects invalid actions', async () => {
    const response = await reviewCandidateRoute(request({ action: 'delete' }), params())
    expect(response.status).toBe(400)
    expect(review.reviewPersonalCandidate).not.toHaveBeenCalled()
  })

  it('returns 409 when the candidate is gone or already processed', async () => {
    review.reviewPersonalCandidate.mockResolvedValue({
      ok: false, reason: 'not_found', action: 'reject',
    })
    const response = await reviewCandidateRoute(request({ action: 'reject' }), params())
    expect(response.status).toBe(409)
  })

  it('passes accept through scoped to the agent and session user', async () => {
    const response = await reviewCandidateRoute(request({ action: 'accept' }), params())
    expect(response.status).toBe(200)
    expect(agentAccess.requireAgentWriteAccess).toHaveBeenCalledWith('agent-1', expect.objectContaining({
      userId: 'user-1',
    }))
    expect(review.reviewPersonalCandidate).toHaveBeenCalledWith({
      agentId: 'agent-1',
      candidateId: 'cand-1',
      action: 'accept',
      actor: 'user-1',
    })
    expect(await response.json()).toEqual({
      ok: true, action: 'accept', evaluationCaseId: 'case-1', datasetVersion: 4, advanced: true,
    })
  })
})
