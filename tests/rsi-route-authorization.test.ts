import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
const runExecutor = vi.hoisted(() => ({ executeEvolutionRun: vi.fn() }))
const orchestrator = vi.hoisted(() => ({ createEvolutionRun: vi.fn() }))
const releaseController = vi.hoisted(() => ({
  approveEvolutionRelease: vi.fn(),
  rejectEvolutionRelease: vi.fn(),
  rollbackEvolutionRelease: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => sessionGuard)
vi.mock('@/lib/evolution/run-executor', () => runExecutor)
vi.mock('@/lib/evolution/orchestrator', () => orchestrator)
vi.mock('@/lib/evolution/release-controller', () => releaseController)
vi.mock('@/lib/memory-learning-service', () => ({
  learnFromTraceFeedback: vi.fn().mockResolvedValue({ applied: true, memoryCount: 1, correctionSaved: false }),
  logMemoryLearningFailure: vi.fn(),
}))

import { GET as listRuns, POST as createRun } from '@/app/api/agents/[id]/evolution-runs/route'
import { POST as executeRun } from '@/app/api/agents/[id]/evolution-runs/[runId]/execute/route'
import { POST as approveRelease } from '@/app/api/evolution-releases/[id]/approve/route'
import { POST as rejectRelease } from '@/app/api/evolution-releases/[id]/reject/route'
import { POST as rollbackRelease } from '@/app/api/evolution-releases/[id]/rollback/route'
import { POST as confirmCandidate } from '@/app/api/agents/[id]/evaluation-candidates/[candidateId]/confirm/route'
import { POST as traceFeedback } from '@/app/api/agents/[id]/evolution/traces/[traceId]/feedback/route'
import { learnFromTraceFeedback } from '@/lib/memory-learning-service'

const userSession = { ok: true, userId: 'user-1', role: 'user' }
const adminSession = { ok: true, userId: 'admin-1', role: 'admin' }

function request(path: string, init?: ConstructorParameters<typeof NextRequest>[1]) {
  return new NextRequest(`http://localhost${path}`, init)
}

describe('RSI route authorization and safety gates', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionGuard.requireSession.mockResolvedValue(userSession)
    vi.mocked(db.agent.findUnique).mockResolvedValue({ id: 'agent-1', createdBy: 'user-1' } as never)
  })

  it('rejects anonymous access to evolution runs', async () => {
    sessionGuard.requireSession.mockResolvedValue({
      ok: false,
      response: new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 }),
    })
    const response = await listRuns(request('/api/agents/agent-1/evolution-runs'), { params: Promise.resolve({ id: 'agent-1' }) })
    expect(response.status).toBe(401)
    expect(db.evolutionRun.findMany).not.toHaveBeenCalled()
  })

  it('hides another owner agent evolution runs', async () => {
    vi.mocked(db.agent.findUnique).mockResolvedValue({ id: 'agent-1', createdBy: 'user-2' } as never)
    const response = await listRuns(request('/api/agents/agent-1/evolution-runs'), { params: Promise.resolve({ id: 'agent-1' }) })
    expect(response.status).toBe(404)
  })

  it('does not allow a regular user to start or execute runs for another owner agent', async () => {
    vi.mocked(db.agent.findUnique).mockResolvedValue({ id: 'agent-1', createdBy: 'user-2' } as never)
    const createResponse = await createRun(request('/api/agents/agent-1/evolution-runs', { method: 'POST', body: '{}' }), { params: Promise.resolve({ id: 'agent-1' }) })
    const executeResponse = await executeRun(request('/api/agents/agent-1/evolution-runs/run-1/execute', { method: 'POST' }), { params: Promise.resolve({ id: 'agent-1', runId: 'run-1' }) })
    expect(createResponse.status).toBe(403)
    expect(executeResponse.status).toBe(403)
    expect(orchestrator.createEvolutionRun).not.toHaveBeenCalled()
    expect(runExecutor.executeEvolutionRun).not.toHaveBeenCalled()
  })

  it('returns conflict when a run cannot be claimed for execution', async () => {
    runExecutor.executeEvolutionRun.mockResolvedValue({
      status: 'completed', run: { id: 'run-1', status: 'completed' }, executed: false,
    })
    const response = await executeRun(request('/api/agents/agent-1/evolution-runs/run-1/execute', { method: 'POST' }), {
      params: Promise.resolve({ id: 'agent-1', runId: 'run-1' }),
    })
    expect(response.status).toBe(409)
  })

  it('does not allow regular users to approve, reject, or roll back releases', async () => {
    const approve = await approveRelease(request('/api/evolution-releases/rel-1/approve', { method: 'POST', body: '{}' }), { params: Promise.resolve({ id: 'rel-1' }) })
    const reject = await rejectRelease(request('/api/evolution-releases/rel-1/reject', { method: 'POST', body: '{}' }), { params: Promise.resolve({ id: 'rel-1' }) })
    const rollback = await rollbackRelease(request('/api/evolution-releases/rel-1/rollback', { method: 'POST', body: '{}' }), { params: Promise.resolve({ id: 'rel-1' }) })
    expect(approve.status).toBe(403)
    expect(reject.status).toBe(403)
    expect(rollback.status).toBe(403)
    expect(releaseController.approveEvolutionRelease).not.toHaveBeenCalled()
  })

  it('allows administrators to approve a release', async () => {
    sessionGuard.requireSession.mockResolvedValue(adminSession)
    vi.mocked(db.evolutionRelease.findUnique).mockResolvedValue({ agentId: 'agent-1' } as never)
    releaseController.approveEvolutionRelease.mockResolvedValue({ id: 'rel-1', status: 'published' })
    const response = await approveRelease(request('/api/evolution-releases/rel-1/approve', { method: 'POST', body: JSON.stringify({ note: 'ok' }) }), { params: Promise.resolve({ id: 'rel-1' }) })
    expect(response.status).toBe(200)
    expect(releaseController.approveEvolutionRelease).toHaveBeenCalledWith('agent-1', 'rel-1', 'admin-1', 'ok')
  })

  it('rejects rollback targets that are not earlier than the published version', async () => {
    sessionGuard.requireSession.mockResolvedValue(adminSession)
    vi.mocked(db.evolutionRelease.findUnique).mockResolvedValue({ agentId: 'agent-1', publishedVersion: 3, status: 'published' } as never)
    const response = await rollbackRelease(request('/api/evolution-releases/rel-1/rollback', {
      method: 'POST', body: JSON.stringify({ version: 3 }),
    }), { params: Promise.resolve({ id: 'rel-1' }) })
    expect(response.status).toBe(400)
    expect(releaseController.rollbackEvolutionRelease).not.toHaveBeenCalled()
  })

  it('rejects invalid assertions before creating a frozen evaluation case', async () => {
    const response = await confirmCandidate(request('/api/agents/agent-1/evaluation-candidates/cand-1/confirm', {
      method: 'POST', body: JSON.stringify({ assertions: [] }),
    }), { params: Promise.resolve({ id: 'agent-1', candidateId: 'cand-1' }) })
    expect(response.status).toBe(400)
    expect(db.evaluationCase.create).not.toHaveBeenCalled()
  })

  it('creates a pending evaluation candidate only for negative or corrected trace feedback', async () => {
    vi.mocked(db.executionTrace.findFirst).mockResolvedValue({
      id: 'trace-1', agentId: 'agent-1', userInput: 'bad answer', finalReply: 'wrong',
      feedback: 'negative', correctionText: null, redactionStatus: 'clean', category: 'general',
    } as never)
    vi.mocked(db.executionTrace.update).mockResolvedValue({
      id: 'trace-1', agentId: 'agent-1', userInput: 'bad answer', finalReply: 'wrong',
      feedback: 'negative', correctionText: null, redactionStatus: 'clean', category: 'general',
    } as never)
    vi.mocked(db.evaluationCandidate.findFirst).mockResolvedValue(null)
    vi.mocked(db.evaluationCandidate.create).mockResolvedValue({ id: 'cand-1' } as never)

    const response = await traceFeedback(request('/api/agents/agent-1/evolution/traces/trace-1/feedback', {
      method: 'POST', body: JSON.stringify({ feedback: 'negative', createCandidate: true }),
    }), { params: Promise.resolve({ id: 'agent-1', traceId: 'trace-1' }) })

    expect(response.status).toBe(200)
    expect(db.evaluationCandidate.create).toHaveBeenCalledOnce()
    expect(learnFromTraceFeedback).toHaveBeenCalledWith(expect.objectContaining({
      agentId: 'agent-1', traceId: 'trace-1', feedback: 'negative',
    }))
  })
})
