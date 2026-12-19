import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_EVOLUTION_BUDGET } from '@/lib/evolution/types'

const mocks = vi.hoisted(() => ({
  runFindUnique: vi.fn(),
  runCount: vi.fn(),
  runCreate: vi.fn(),
  agentVersionFindFirst: vi.fn(),
  selectCurriculumTarget: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    evolutionRun: {
      findUnique: mocks.runFindUnique,
      count: mocks.runCount,
      create: mocks.runCreate,
    },
    agentVersion: { findFirst: mocks.agentVersionFindFirst },
  },
}))

vi.mock('@/lib/evolution/curriculum', () => ({
  selectCurriculumTarget: mocks.selectCurriculumTarget,
}))

import { createEvolutionRun } from '@/lib/evolution/orchestrator'

describe('createEvolutionRun', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.runFindUnique.mockResolvedValue(null)
    mocks.runCount.mockResolvedValue(0)
    mocks.selectCurriculumTarget.mockResolvedValue({ category: 'general', sampleCount: 3, averageScore: 0.2, datasetVersion: 4 })
    mocks.agentVersionFindFirst.mockResolvedValue({ version: 2 })
    mocks.runCreate.mockResolvedValue({ id: 'run-1', status: 'pending' })
  })

  it('replays an idempotent request before applying the window rate limit', async () => {
    const existing = { id: 'run-old', status: 'completed' }
    mocks.runFindUnique.mockResolvedValue(existing)
    mocks.runCount.mockResolvedValue(99)

    const result = await createEvolutionRun('agent-1', 'manual', DEFAULT_EVOLUTION_BUDGET, 'user-1', 'same-key')

    expect(result).toEqual({ status: 'running', run: existing, replayed: true })
    expect(mocks.runCount).not.toHaveBeenCalled()
    expect(mocks.selectCurriculumTarget).not.toHaveBeenCalled()
  })

  it('returns budget_exhausted when the run window is full', async () => {
    mocks.runCount.mockResolvedValue(DEFAULT_EVOLUTION_BUDGET.maxRunsPerWindow)

    const result = await createEvolutionRun('agent-1', 'manual')

    expect(result).toEqual({ status: 'budget_exhausted', run: null })
    expect(mocks.runCreate).not.toHaveBeenCalled()
  })

  it('creates a pending run bound to the curriculum target and current baseline', async () => {
    const result = await createEvolutionRun('agent-1', 'manual', DEFAULT_EVOLUTION_BUDGET, 'user-1', 'key-1', 'model-x')

    expect(result.status).toBe('pending')
    expect(mocks.runCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        agentId: 'agent-1', targetCategory: 'general', baselineVersion: 2, datasetVersion: 4,
        requestedBy: 'user-1', idempotencyKey: 'key-1', model: 'model-x', status: 'pending',
      }),
    }))
  })

  it('recovers an idempotent race on the unique key', async () => {
    const existing = { id: 'run-race', status: 'pending' }
    mocks.runFindUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(existing)
    mocks.runCreate.mockRejectedValue({ code: 'P2002' })

    const result = await createEvolutionRun('agent-1', 'manual', DEFAULT_EVOLUTION_BUDGET, 'user-1', 'race-key')

    expect(result).toEqual({ status: 'running', run: existing, replayed: true })
  })
})
