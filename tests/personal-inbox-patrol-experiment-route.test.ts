import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
const agentAccess = vi.hoisted(() => ({
  requireAgentAccess: vi.fn(),
  requireAgentWriteAccess: vi.fn(),
}))
const patrolLib = vi.hoisted(() => ({
  getInboxPatrolPolicy: vi.fn(),
  startInboxPatrolExperiment: vi.fn(),
  startInboxPatrolExperimentSeries: vi.fn(),
  adoptInboxPatrolExperiment: vi.fn(),
  discardInboxPatrolExperiment: vi.fn(),
}))
const insightsLib = vi.hoisted(() => ({ buildPersonalInsights: vi.fn() }))

vi.mock('@/lib/session-guard', () => sessionGuard)
vi.mock('@/lib/agent-access', () => agentAccess)
vi.mock('@/lib/personal-inbox-patrol', () => patrolLib)
vi.mock('@/lib/personal-insights', () => insightsLib)

import {
  GET,
  POST,
} from '@/app/api/agents/[id]/personal/inbox/patrol/experiment/route'

function request(method: 'GET' | 'POST', body?: unknown) {
  return new NextRequest('http://localhost/api/agents/agent-1/personal/inbox/patrol/experiment', {
    method,
    ...(body !== undefined
      ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }
      : {}),
  })
}

function params() {
  return { params: Promise.resolve({ id: 'agent-1' }) }
}

const RECOMMENDATION = {
  minPriority: 'medium',
  reasonCode: 'coverage_gap',
  confidence: 75,
  currentMinPriority: 'high',
  autoArchive: true,
  autoTask: true,
  currentAutoArchive: true,
  currentAutoTask: true,
  archive: {
    minPriority: 'medium',
    currentMinPriority: 'high',
    reasonCode: 'coverage_gap',
    confidence: 60,
  },
  task: {
    minPriority: 'high',
    currentMinPriority: 'high',
    reasonCode: 'balanced',
    confidence: 50,
  },
  sources: [],
  sourceMinPriority: [],
}

const ACTIVE_EXPERIMENT = {
  experiment: {
    id: 'exp-1',
    status: 'running',
    startedAt: '2026-12-20T09:00:00.000Z',
    controlVersion: 2,
    candidateFingerprint: 'fingerprint',
  },
  evaluation: {
    experimentId: 'exp-1',
    status: 'improving',
    decision: 'adopt',
    reasonCode: 'quality_gain',
    confidence: 95,
    controlAdoptionRate: 50,
    candidateAdoptionRate: 90,
    controlQualityScore: 50,
    candidateQualityScore: 90,
    adoptionDelta: 40,
    qualityDelta: 40,
  },
}

describe('personal inbox patrol experiment route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionGuard.requireSession.mockResolvedValue({ ok: true, userId: 'user-1' })
    agentAccess.requireAgentAccess.mockResolvedValue(true)
    agentAccess.requireAgentWriteAccess.mockResolvedValue(true)
    insightsLib.buildPersonalInsights.mockResolvedValue({
      patrol: {
        policyVersion: 2,
        recommendation: RECOMMENDATION,
        experiment: { active: null, history: [] },
      },
    })
    patrolLib.getInboxPatrolPolicy.mockResolvedValue({
      version: 2,
      enabled: true,
      minPriority: 'high',
      autoArchive: true,
      autoTask: true,
      archiveMinPriority: 'high',
      taskMinPriority: 'high',
      sourceMinPriority: {},
      maxPerRun: 5,
    })
    patrolLib.startInboxPatrolExperiment.mockResolvedValue({
      ok: true,
      experiment: {
        id: 'exp-1',
        status: 'running',
        startedAt: '2026-12-30T09:00:00.000Z',
        controlVersion: 2,
        candidateFingerprint: 'fingerprint',
      },
    })
    patrolLib.startInboxPatrolExperimentSeries.mockResolvedValue({
      ok: true,
      experiment: {
        id: 'exp-series',
        status: 'running',
        startedAt: '2026-12-30T09:00:00.000Z',
        controlVersion: 2,
        candidateFingerprint: 'candidate-1',
        candidatePolicy: { version: 2, enabled: true, minPriority: 'medium' },
        candidates: [
          { id: 'candidate-1', policy: { minPriority: 'medium' }, fingerprint: 'candidate-1' },
          { id: 'candidate-2', policy: { minPriority: 'medium' }, fingerprint: 'candidate-2' },
        ],
      },
    })
    patrolLib.adoptInboxPatrolExperiment.mockResolvedValue({
      ok: true,
      experiment: { id: 'exp-1', status: 'adopted', adoptedVersion: 3 },
      policy: { version: 3, minPriority: 'medium' },
    })
    patrolLib.discardInboxPatrolExperiment.mockResolvedValue({
      ok: true,
      experiment: { id: 'exp-1', status: 'discarded' },
    })
  })

  it('rejects anonymous reads and returns experiment state for readers', async () => {
    sessionGuard.requireSession.mockResolvedValueOnce({
      ok: false,
      response: new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 }),
    })
    expect((await GET(request('GET'), params())).status).toBe(401)

    insightsLib.buildPersonalInsights.mockResolvedValueOnce({
      patrol: {
        policyVersion: 2,
        recommendation: RECOMMENDATION,
        experiment: { active: ACTIVE_EXPERIMENT, history: [ACTIVE_EXPERIMENT] },
      },
    })
    const response = await GET(request('GET'), params())
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      policyVersion: 2,
      experiment: { active: ACTIVE_EXPERIMENT, history: [ACTIVE_EXPERIMENT] },
    })
  })

  it('starts an experiment from the recommended complete policy patch', async () => {
    const response = await POST(request('POST', { action: 'start' }), params())

    expect(response.status).toBe(201)
    expect(await response.json()).toEqual({
      experiment: expect.objectContaining({ id: 'exp-1', status: 'running' }),
    })
    expect(patrolLib.startInboxPatrolExperiment).toHaveBeenCalledWith(
      'agent-1',
      expect.objectContaining({
        version: 2,
        enabled: true,
        minPriority: 'medium',
        archiveMinPriority: 'medium',
        taskMinPriority: 'high',
      }),
      { maxDurationDays: undefined }
    )
  })

  it('passes optional experiment duration and rejects invalid values', async () => {
    const response = await POST(
      request('POST', { action: 'start', maxDurationDays: 14 }),
      params()
    )
    expect(response.status).toBe(201)
    expect(patrolLib.startInboxPatrolExperiment).toHaveBeenCalledWith(
      'agent-1',
      expect.objectContaining({ minPriority: 'medium' }),
      { maxDurationDays: 14 }
    )

    const invalid = await POST(
      request('POST', { action: 'start', maxDurationDays: 'not-a-number' }),
      params()
    )
    expect(invalid.status).toBe(400)
    expect(patrolLib.startInboxPatrolExperiment).toHaveBeenCalledTimes(1)
  })

  it('requires policy enablement and write access before starting', async () => {
    agentAccess.requireAgentWriteAccess.mockResolvedValueOnce(false)
    expect((await POST(request('POST', { action: 'start' }), params())).status).toBe(403)

    patrolLib.getInboxPatrolPolicy.mockResolvedValueOnce({
      version: 2,
      enabled: false,
      minPriority: 'high',
      autoArchive: false,
      autoTask: false,
      archiveMinPriority: 'high',
      taskMinPriority: 'high',
      sourceMinPriority: {},
      maxPerRun: 5,
    })
    const disabled = await POST(request('POST', { action: 'start' }), params())
    expect(disabled.status).toBe(409)
    expect(patrolLib.startInboxPatrolExperiment).not.toHaveBeenCalled()
  })

  it('only adopts an experiment when MoonBit evaluation recommends adoption', async () => {
    insightsLib.buildPersonalInsights.mockResolvedValueOnce({
      patrol: {
        policyVersion: 2,
        recommendation: RECOMMENDATION,
        experiment: { active: ACTIVE_EXPERIMENT, history: [ACTIVE_EXPERIMENT] },
      },
    })
    const adopted = await POST(
      request('POST', { action: 'adopt', experimentId: 'exp-1' }),
      params()
    )
    expect(adopted.status).toBe(200)
    expect(await adopted.json()).toEqual({
      experiment: { id: 'exp-1', status: 'adopted', adoptedVersion: 3 },
      policy: { version: 3, minPriority: 'medium' },
    })
    expect(patrolLib.adoptInboxPatrolExperiment).toHaveBeenCalledWith(
      'agent-1',
      'exp-1',
      {
        reasonCode: 'quality_gain',
        confidence: 95,
        evaluation: ACTIVE_EXPERIMENT.evaluation,
      }
    )

    insightsLib.buildPersonalInsights.mockResolvedValueOnce({
      patrol: {
        policyVersion: 2,
        recommendation: RECOMMENDATION,
        experiment: {
          active: {
            ...ACTIVE_EXPERIMENT,
            evaluation: {
              ...ACTIVE_EXPERIMENT.evaluation,
              decision: 'keep_running',
              status: 'stable',
            },
          },
          history: [],
        },
      },
    })
    const blocked = await POST(
      request('POST', { action: 'adopt', experimentId: 'exp-1' }),
      params()
    )
    expect(blocked.status).toBe(409)
    expect(patrolLib.adoptInboxPatrolExperiment).toHaveBeenCalledTimes(1)
  })

  it('stops a running experiment without modifying the control policy', async () => {
    insightsLib.buildPersonalInsights.mockResolvedValueOnce({
      patrol: {
        policyVersion: 2,
        recommendation: RECOMMENDATION,
        experiment: { active: ACTIVE_EXPERIMENT, history: [ACTIVE_EXPERIMENT] },
      },
    })
    const response = await POST(
      request('POST', { action: 'discard', experimentId: 'exp-1' }),
      params()
    )
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      experiment: { id: 'exp-1', status: 'discarded' },
    })
    expect(patrolLib.discardInboxPatrolExperiment).toHaveBeenCalledWith(
      'agent-1',
      'exp-1',
      {
        reasonCode: 'manual_stop',
        confidence: 95,
        evaluation: ACTIVE_EXPERIMENT.evaluation,
      }
    )
    expect(patrolLib.adoptInboxPatrolExperiment).not.toHaveBeenCalled()
  })

  it('starts a generated multi-candidate series and validates candidate adoption', async () => {
    const response = await POST(
      request('POST', { action: 'start', mode: 'series' }),
      params()
    )
    expect(response.status).toBe(201)
    expect(await response.json()).toEqual({
      experiment: expect.objectContaining({
        id: 'exp-series',
        status: 'running',
        candidates: expect.any(Array),
      }),
    })
    expect(patrolLib.startInboxPatrolExperiment).not.toHaveBeenCalled()
    expect(patrolLib.startInboxPatrolExperimentSeries).toHaveBeenCalledWith(
      'agent-1',
      [
        expect.objectContaining({
          minPriority: 'medium',
          archiveMinPriority: 'medium',
          taskMinPriority: 'high',
          sourceMinPriority: {},
        }),
        expect.objectContaining({
          minPriority: 'medium',
          archiveMinPriority: 'medium',
          taskMinPriority: 'medium',
          sourceMinPriority: {},
        }),
      ],
      { maxDurationDays: undefined }
    )

    const seriesActive = {
      experiment: {
        ...ACTIVE_EXPERIMENT.experiment,
        candidates: [
          { id: 'candidate-1', policy: { minPriority: 'medium' }, fingerprint: 'candidate-1' },
          { id: 'candidate-2', policy: { minPriority: 'low' }, fingerprint: 'candidate-2' },
        ],
      },
      evaluation: {
        ...ACTIVE_EXPERIMENT.evaluation,
        candidateMetrics: {
          ...ACTIVE_EXPERIMENT.evaluation,
          arm: 'candidate',
          candidateId: 'candidate-2',
          runs: 4,
          scanned: 40,
          triaged: 0,
          autoApplied: 36,
          manualApplied: 0,
          waiting: 4,
          failed: 0,
          adoptionRate: 90,
        },
        series: {
          action: 'promote',
          selectedCandidateId: 'candidate-2',
          recommendedCandidateId: 'candidate-2',
          currentCandidateId: 'candidate-1',
          earlyConverged: true,
          exploredCandidates: 1,
          totalCandidates: 2,
          controlQualityScore: 50,
          candidates: [],
        },
      },
    }
    insightsLib.buildPersonalInsights.mockResolvedValueOnce({
      patrol: {
        policyVersion: 2,
        recommendation: RECOMMENDATION,
        experiment: { active: seriesActive, history: [seriesActive] },
      },
    })
    const blocked = await POST(
      request('POST', {
        action: 'adopt',
        experimentId: 'exp-1',
        candidateId: 'candidate-1',
      }),
      params()
    )
    expect(blocked.status).toBe(409)
    expect(patrolLib.adoptInboxPatrolExperiment).not.toHaveBeenCalled()

    insightsLib.buildPersonalInsights.mockResolvedValueOnce({
      patrol: {
        policyVersion: 2,
        recommendation: RECOMMENDATION,
        experiment: { active: seriesActive, history: [seriesActive] },
      },
    })
    const adopted = await POST(
      request('POST', {
        action: 'adopt',
        experimentId: 'exp-1',
        candidateId: 'candidate-2',
      }),
      params()
    )
    expect(adopted.status).toBe(200)
    expect(patrolLib.adoptInboxPatrolExperiment).toHaveBeenCalledWith(
      'agent-1',
      'exp-1',
      expect.objectContaining({
        candidateId: 'candidate-2',
        reasonCode: 'quality_gain',
      })
    )
  })
})
