import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  agentFindMany: vi.fn(),
  evaluationCaseCount: vi.fn(),
  evaluationCandidateCount: vi.fn(),
  evolutionReleaseCount: vi.fn(),
  evolutionRunCount: vi.fn(),
  evaluationCaseFindFirst: vi.fn(),
  agentVersionFindFirst: vi.fn(),
  evolutionRunFindFirst: vi.fn(),
  createEvolutionRun: vi.fn(),
  executeEvolutionRun: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    agent: {
      findMany: mocks.agentFindMany,
    },
    agentVersion: { findFirst: mocks.agentVersionFindFirst },
    evaluationCase: {
      count: mocks.evaluationCaseCount,
      findFirst: mocks.evaluationCaseFindFirst,
    },
    evaluationCandidate: { count: mocks.evaluationCandidateCount },
    evolutionRelease: { count: mocks.evolutionReleaseCount },
    evolutionRun: {
      count: mocks.evolutionRunCount,
      findFirst: mocks.evolutionRunFindFirst,
    },
  },
}))
vi.mock('@/lib/evolution/orchestrator', () => ({
  createEvolutionRun: mocks.createEvolutionRun,
}))
vi.mock('@/lib/evolution/run-executor', () => ({
  executeEvolutionRun: mocks.executeEvolutionRun,
}))

import { advanceEvolutionFlywheel, evaluateEvolutionFlywheelForAgents } from '@/lib/evolution/flywheel'

describe('evolution flywheel', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.evaluationCaseCount.mockResolvedValue(3)
    mocks.evaluationCandidateCount.mockResolvedValue(2)
    mocks.evolutionReleaseCount.mockResolvedValue(0)
    mocks.evolutionRunCount.mockResolvedValue(0)
    mocks.evaluationCaseFindFirst.mockResolvedValue({ datasetVersion: 4 })
    mocks.agentVersionFindFirst.mockResolvedValue({ version: 2 })
    mocks.evolutionRunFindFirst.mockResolvedValue({
      id: 'run-old',
      status: 'completed',
      datasetVersion: 3,
      baselineVersion: 2,
      updatedAt: new Date(),
    })
  })

  it('creates and executes one idempotent run for a fresh frozen dataset', async () => {
    mocks.createEvolutionRun.mockResolvedValue({ status: 'pending', run: { id: 'run-new' }, replayed: false })
    mocks.executeEvolutionRun.mockResolvedValue({ status: 'completed', executed: true })

    const result = await advanceEvolutionFlywheel('agent-1', 'user-1')

    expect(result.decision.action).toBe('start_run')
    expect(mocks.createEvolutionRun).toHaveBeenCalledWith(
      'agent-1',
      'automatic',
      expect.objectContaining({ minimumCases: 3 }),
      'user-1',
      'flywheel:agent-1:dataset-4:baseline-2'
    )
    expect(mocks.executeEvolutionRun).toHaveBeenCalledWith('agent-1', 'run-new', 'user-1')
    expect(result.run).toEqual({ id: 'run-new', status: 'completed', executed: true })
  })

  it('starts the first run when no previous dataset evaluation exists', async () => {
    mocks.evolutionRunFindFirst.mockResolvedValue(null)
    mocks.createEvolutionRun.mockResolvedValue({ status: 'pending', run: { id: 'run-first' }, replayed: false })
    mocks.executeEvolutionRun.mockResolvedValue({ status: 'completed', executed: true })

    const result = await advanceEvolutionFlywheel('agent-1')

    expect(result.run?.id).toBe('run-first')
    expect(mocks.createEvolutionRun).toHaveBeenCalledOnce()
  })

  it('waits for administrator approval before consuming another run', async () => {
    mocks.evolutionReleaseCount.mockResolvedValue(1)

    const result = await advanceEvolutionFlywheel('agent-1')

    expect(result.decision.action).toBe('await_approval')
    expect(result.decision.reviewBacklog).toBe(2)
    expect(mocks.createEvolutionRun).not.toHaveBeenCalled()
    expect(mocks.executeEvolutionRun).not.toHaveBeenCalled()
  })

  it('does not repeatedly run the same dataset and baseline', async () => {
    mocks.evolutionRunFindFirst.mockResolvedValue({
      id: 'run-current',
      status: 'completed',
      datasetVersion: 4,
      baselineVersion: 2,
      updatedAt: new Date(),
    })

    const result = await advanceEvolutionFlywheel('agent-1')

    expect(result.decision.action).toBe('up_to_date')
    expect(mocks.createEvolutionRun).not.toHaveBeenCalled()
  })

  it('uses a new idempotency key when retrying a failed snapshot', async () => {
    mocks.evolutionRunFindFirst.mockResolvedValue({
      id: 'run-failed',
      status: 'failed',
      datasetVersion: 4,
      baselineVersion: 2,
      updatedAt: new Date(Date.now() - 16 * 60_000),
    })
    mocks.createEvolutionRun.mockResolvedValue({ status: 'pending', run: { id: 'run-retry' }, replayed: false })
    mocks.executeEvolutionRun.mockResolvedValue({ status: 'completed', executed: true })

    const result = await advanceEvolutionFlywheel('agent-1')

    expect(result.decision.action).toBe('retry')
    expect(mocks.createEvolutionRun.mock.calls[0][4]).toContain(':retry:')
  })

  it('sweeps only active agents already connected to evolution data', async () => {
    mocks.agentFindMany.mockResolvedValue([{ id: 'agent-1' }])
    mocks.createEvolutionRun.mockResolvedValue({ status: 'budget_exhausted', run: null })

    const result = await evaluateEvolutionFlywheelForAgents()

    expect(result.evaluated).toBe(1)
    expect(result.started).toBe(0)
    expect(result.agentIds).toEqual(['agent-1'])
    expect(mocks.agentFindMany).toHaveBeenCalledWith(expect.objectContaining({ take: 20 }))
  })
})
