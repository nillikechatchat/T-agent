import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  candidateFindFirst: vi.fn(),
  candidateUpdateMany: vi.fn(),
  releaseFindFirst: vi.fn(),
  releaseCreate: vi.fn(),
  releaseUpdate: vi.fn(),
  releaseUpdateMany: vi.fn(),
  agentVersionFindFirst: vi.fn(),
  applyCandidate: vi.fn(),
  restoreVersion: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    evolutionCandidate: { findFirst: mocks.candidateFindFirst, updateMany: mocks.candidateUpdateMany },
    evolutionRelease: {
      findFirst: mocks.releaseFindFirst,
      create: mocks.releaseCreate,
      update: mocks.releaseUpdate,
      updateMany: mocks.releaseUpdateMany,
    },
    agentVersion: { findFirst: mocks.agentVersionFindFirst },
  },
}))

vi.mock('@/lib/agent-config', () => ({
  applyEvolutionCandidateConfig: mocks.applyCandidate,
  restoreEvolutionVersion: mocks.restoreVersion,
}))

import {
  approveEvolutionRelease,
  createEvolutionRelease,
  rejectEvolutionRelease,
  rollbackEvolutionRelease,
} from '@/lib/evolution/release-controller'

const decision = {
  allowed: true,
  status: 'passed' as const,
  reasons: [],
  improvements: { targetScore: 1, regressionPassRate: 1, safetyPassRate: 1, latencyRatio: 0, tokenRatio: 0 },
}

describe('evolution release controller', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.agentVersionFindFirst.mockResolvedValue({ version: 1 })
  })

  it('creates a pending release only for a passed candidate on the current baseline', async () => {
    mocks.candidateFindFirst.mockResolvedValue({
      id: 'cand-1', parentVersion: 1, run: { baselineVersion: 1, datasetVersion: 1 },
    })
    mocks.releaseFindFirst.mockResolvedValue(null)
    mocks.releaseCreate.mockResolvedValue({ id: 'rel-1', status: 'pending_approval' })

    const release = await createEvolutionRelease('agent-1', 'cand-1', decision)

    expect(release?.id).toBe('rel-1')
    expect(mocks.releaseCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ agentId: 'agent-1', candidateId: 'cand-1' }),
    }))
    expect(JSON.parse(mocks.releaseCreate.mock.calls[0][0].data.note).decision).toEqual(decision)
  })

  it('refuses to create a release when the gate did not allow it', async () => {
    expect(await createEvolutionRelease('agent-1', 'cand-1', { ...decision, allowed: false })).toBeNull()
    expect(mocks.candidateFindFirst).not.toHaveBeenCalled()
  })

  it('refuses to create a release when the baseline changed', async () => {
    mocks.candidateFindFirst.mockResolvedValue({
      id: 'cand-1', parentVersion: 1, run: { baselineVersion: 1, datasetVersion: 1 },
    })
    mocks.agentVersionFindFirst.mockResolvedValue({ version: 2 })
    expect(await createEvolutionRelease('agent-1', 'cand-1', decision)).toBeNull()
    expect(mocks.releaseCreate).not.toHaveBeenCalled()
  })

  it('approves, applies the candidate, and records the published version', async () => {
    mocks.releaseFindFirst.mockResolvedValue({
      id: 'rel-1',
      status: 'pending_approval',
      note: JSON.stringify({ decision }),
      candidate: {
        id: 'cand-1',
        status: 'passed',
        config: JSON.stringify({ personality: 'new persona', temperature: 0.4 }),
        policyResult: JSON.stringify({ allowed: true }),
        changeSummary: 'improve persona',
        run: { baselineVersion: 1 },
      },
    })
    mocks.releaseUpdateMany.mockResolvedValue({ count: 1 })
    mocks.applyCandidate.mockResolvedValue(2)
    mocks.releaseUpdate.mockResolvedValue({ id: 'rel-1', status: 'published', publishedVersion: 2 })

    const published = await approveEvolutionRelease('agent-1', 'rel-1', 'admin-1', 'approved')

    expect(published?.status).toBe('published')
    expect(mocks.applyCandidate).toHaveBeenCalledWith('agent-1', { personality: 'new persona', temperature: 0.4 }, expect.stringContaining('RSI'))
    expect(mocks.releaseUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'published', publishedVersion: 2, note: expect.stringContaining('"approvalNote":"approved"') }),
    }))
  })

  it('preserves the gate decision when publishing fails and allows retry', async () => {
    mocks.releaseFindFirst.mockResolvedValue({
      id: 'rel-1',
      status: 'pending_approval',
      note: JSON.stringify({ decision }),
      candidate: {
        id: 'cand-1',
        status: 'passed',
        config: JSON.stringify({ personality: 'new persona' }),
        policyResult: JSON.stringify({ allowed: true }),
        changeSummary: 'improve persona',
        run: { baselineVersion: 1 },
      },
    })
    mocks.releaseUpdateMany.mockResolvedValue({ count: 1 })
    mocks.applyCandidate.mockRejectedValue(new Error('disk full'))

    await expect(approveEvolutionRelease('agent-1', 'rel-1', 'admin-1', 'approved')).rejects.toThrow('disk full')

    const revert = mocks.releaseUpdateMany.mock.calls.at(-1)?.[0]
    expect(revert.data.status).toBe('pending_approval')
    const note = JSON.parse(revert.data.note)
    expect(note.decision).toEqual(decision)
    expect(note.publishError).toContain('disk full')
  })

  it('does not approve when the policy result was not allowed', async () => {
    mocks.releaseFindFirst.mockResolvedValue({
      id: 'rel-1',
      status: 'pending_approval',
      candidate: {
        id: 'cand-1', status: 'passed', config: '{}', policyResult: JSON.stringify({ allowed: false }),
        changeSummary: '', run: { baselineVersion: 1 },
      },
    })
    expect(await approveEvolutionRelease('agent-1', 'rel-1', 'admin-1')).toBeNull()
    expect(mocks.applyCandidate).not.toHaveBeenCalled()
  })

  it('marks a pending release stale and rejected when the baseline changed before approval', async () => {
    mocks.releaseFindFirst.mockResolvedValue({
      id: 'rel-1',
      status: 'pending_approval',
      candidate: {
        id: 'cand-1', status: 'passed', config: JSON.stringify({ personality: 'new persona' }), policyResult: JSON.stringify({ allowed: true }),
        changeSummary: '', run: { baselineVersion: 1 },
      },
    })
    mocks.agentVersionFindFirst.mockResolvedValue({ version: 2 })
    expect(await approveEvolutionRelease('agent-1', 'rel-1', 'admin-1')).toBeNull()
    expect(mocks.candidateUpdateMany).toHaveBeenCalledWith({ where: { id: 'cand-1', status: 'passed' }, data: { status: 'stale' } })
    expect(mocks.releaseUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'rel-1', status: 'pending_approval' },
      data: expect.objectContaining({ status: 'rejected' }),
    }))
  })

  it('rejects a pending release once and reports missing releases', async () => {
    mocks.releaseFindFirst.mockResolvedValue({ note: JSON.stringify({ decision }) })
    mocks.releaseUpdateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 })
    expect(await rejectEvolutionRelease('agent-1', 'rel-1', 'admin-1', 'no')).toBe(true)
    expect(await rejectEvolutionRelease('agent-1', 'rel-1', 'admin-1', 'no')).toBe(false)
  })

  it('rolls back a version and marks published releases as rolled back', async () => {
    mocks.restoreVersion.mockResolvedValue(true)
    mocks.releaseUpdateMany.mockResolvedValue({ count: 1 })
    expect(await rollbackEvolutionRelease('agent-1', 1, 'bad rollout')).toBe(true)
    expect(mocks.restoreVersion).toHaveBeenCalledWith('agent-1', 1, 'bad rollout')
    expect(mocks.releaseUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { agentId: 'agent-1', status: 'published', publishedVersion: { gt: 1 } },
      data: { status: 'rolled_back' },
    }))
  })

  it('includes the rollback actor in the version audit note', async () => {
    mocks.restoreVersion.mockResolvedValue(true)
    mocks.releaseUpdateMany.mockResolvedValue({ count: 1 })
    expect(await rollbackEvolutionRelease('agent-1', 1, 'bad rollout', 'admin-1')).toBe(true)
    expect(mocks.restoreVersion).toHaveBeenCalledWith('agent-1', 1, 'bad rollout（操作人：admin-1）')
  })
})
