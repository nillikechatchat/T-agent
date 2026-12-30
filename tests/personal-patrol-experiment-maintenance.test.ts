import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  agentFindMany: vi.fn(),
  getInboxPatrolExperiments: vi.fn(),
  buildPersonalInsights: vi.fn(),
  discardInboxPatrolExperiment: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: { agent: { findMany: mocks.agentFindMany } },
}))
vi.mock('@/lib/personal-inbox-patrol', () => ({
  getInboxPatrolExperiments: mocks.getInboxPatrolExperiments,
  discardInboxPatrolExperiment: mocks.discardInboxPatrolExperiment,
}))
vi.mock('@/lib/personal-insights', () => ({
  buildPersonalInsights: mocks.buildPersonalInsights,
}))

import { reconcileExpiredPatrolExperiments } from '@/lib/personal-patrol-experiment-maintenance'

const NOW = new Date('2026-12-30T09:00:00.000Z')
const DAY_MS = 86_400_000

function runningExperiment(overrides: Record<string, unknown> = {}) {
  return {
    id: 'exp-1',
    status: 'running',
    startedAt: new Date(NOW.getTime() - 22 * DAY_MS).toISOString(),
    maxDurationDays: 21,
    controlVersion: 2,
    controlPolicy: { version: 2, enabled: true },
    candidatePolicy: { version: 2, enabled: true },
    candidateFingerprint: 'fingerprint',
    ...overrides,
  }
}

function activeInsights(
  experiment: ReturnType<typeof runningExperiment>,
  evaluation: Record<string, unknown>
) {
  return {
    patrol: {
      experiment: {
        active: {
          experiment,
          evaluation: {
            experimentId: experiment.id,
            elapsedDays: 22,
            maxDurationDays: 21,
            remainingDays: 0,
            expired: true,
            ...evaluation,
          },
        },
      },
    },
  }
}

describe('patrol experiment maintenance', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.agentFindMany.mockResolvedValue([{ id: 'agent-1' }])
  })

  it('auto-discards expired experiments whose evaluation reached max duration', async () => {
    const experiment = runningExperiment()
    mocks.getInboxPatrolExperiments.mockResolvedValue([experiment])
    mocks.buildPersonalInsights.mockResolvedValue(activeInsights(experiment, {
      status: 'stable',
      decision: 'discard',
      reasonCode: 'max_duration_reached',
      confidence: 68,
    }))
    mocks.discardInboxPatrolExperiment.mockResolvedValue({
      ok: true,
      experiment: {
        ...experiment,
        status: 'discarded',
        decidedAt: NOW.toISOString(),
        decisionReasonCode: 'max_duration_reached',
      },
    })

    const result = await reconcileExpiredPatrolExperiments(NOW)

    expect(result).toEqual({ agents: 1, expired: 1, discarded: 1 })
    expect(mocks.buildPersonalInsights).toHaveBeenCalledWith('agent-1', {
      now: NOW,
      windowDays: 14,
    })
    expect(mocks.discardInboxPatrolExperiment).toHaveBeenCalledWith(
      'agent-1',
      'exp-1',
      expect.objectContaining({
        reasonCode: 'max_duration_reached',
        confidence: 68,
        now: NOW,
      })
    )
  })

  it('keeps expired experiments with a strong adopt or regression signal', async () => {
    const experiment = runningExperiment()
    mocks.getInboxPatrolExperiments.mockResolvedValue([experiment])
    mocks.buildPersonalInsights.mockResolvedValue(activeInsights(experiment, {
      status: 'improving',
      decision: 'adopt',
      reasonCode: 'quality_gain',
      confidence: 95,
    }))

    const result = await reconcileExpiredPatrolExperiments(NOW)

    expect(result).toEqual({ agents: 1, expired: 1, discarded: 0 })
    expect(mocks.discardInboxPatrolExperiment).not.toHaveBeenCalled()
  })

  it('skips running experiments before max duration is reached', async () => {
    mocks.getInboxPatrolExperiments.mockResolvedValue([
      runningExperiment({
        startedAt: new Date(NOW.getTime() - 5 * DAY_MS).toISOString(),
      }),
    ])

    const result = await reconcileExpiredPatrolExperiments(NOW)

    expect(result).toEqual({ agents: 1, expired: 0, discarded: 0 })
    expect(mocks.buildPersonalInsights).not.toHaveBeenCalled()
    expect(mocks.discardInboxPatrolExperiment).not.toHaveBeenCalled()
  })

  it('continues across agents when one agent fails', async () => {
    const experiment = runningExperiment({ id: 'exp-2' })
    mocks.agentFindMany.mockResolvedValue([{ id: 'agent-1' }, { id: 'agent-2' }])
    mocks.getInboxPatrolExperiments
      .mockRejectedValueOnce(new Error('preference unavailable'))
      .mockResolvedValueOnce([experiment])
    mocks.buildPersonalInsights.mockResolvedValue(activeInsights(experiment, {
      decision: 'discard',
      reasonCode: 'max_duration_reached',
      confidence: 60,
    }))
    mocks.discardInboxPatrolExperiment.mockResolvedValue({
      ok: true,
      experiment: { ...experiment, status: 'discarded' },
    })

    const result = await reconcileExpiredPatrolExperiments(NOW)

    expect(result).toEqual({ agents: 2, expired: 1, discarded: 1 })
    expect(mocks.discardInboxPatrolExperiment).toHaveBeenCalledWith(
      'agent-2',
      'exp-2',
      expect.objectContaining({ reasonCode: 'max_duration_reached' })
    )
  })
})
