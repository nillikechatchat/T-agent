import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_EVOLUTION_BUDGET } from '@/lib/evolution/types'

const mocks = vi.hoisted(() => ({
  runUpdateMany: vi.fn(),
  runFindFirst: vi.fn(),
  runUpdate: vi.fn(),
  agentVersionFindFirst: vi.fn(),
  agentFindUnique: vi.fn(),
  evaluationCaseFindMany: vi.fn(),
  candidateCreate: vi.fn(),
  candidateUpdate: vi.fn(),
  evaluationCreate: vi.fn(),
  guard: vi.fn(),
  createRelease: vi.fn(),
  chatCompletion: vi.fn(),
  resolveModel: vi.fn(),
  readFile: vi.fn(),
  hermesChat: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    evolutionRun: { updateMany: mocks.runUpdateMany, findFirst: mocks.runFindFirst, update: mocks.runUpdate },
    agentVersion: { findFirst: mocks.agentVersionFindFirst },
    agent: { findUnique: mocks.agentFindUnique },
    evaluationCase: { findMany: mocks.evaluationCaseFindMany },
    evolutionCandidate: { create: mocks.candidateCreate, update: mocks.candidateUpdate },
    evolutionEvaluation: { create: mocks.evaluationCreate },
  },
}))

vi.mock('@/lib/llm', () => ({
  chatCompletion: mocks.chatCompletion,
  resolveModel: mocks.resolveModel,
}))

vi.mock('@/lib/workspace', () => ({ readFile: mocks.readFile }))
vi.mock('@/lib/evolution/candidate-policy-guard', () => ({ guardEvolutionCandidate: mocks.guard }))
vi.mock('@/lib/evolution/release-controller', () => ({ createEvolutionRelease: mocks.createRelease }))
vi.mock('@/lib/hermes', () => ({ hermesChat: mocks.hermesChat }))

import { executeEvolutionRun } from '@/lib/evolution/run-executor'

const budget = JSON.stringify({
  ...DEFAULT_EVOLUTION_BUDGET,
  maxCandidates: 1,
  maxModelCalls: 20,
})

const baseRun = {
  id: 'run-1',
  agentId: 'agent-1',
  status: 'pending',
  trigger: 'manual',
  targetCategory: 'general',
  baselineVersion: 1,
  datasetVersion: 1,
  model: 'test-model',
  budget,
}

const targetCases = [
  { id: 't1', category: 'general', input: 'target-1', assertions: JSON.stringify([{ type: 'contains', value: 'good' }]), riskLevel: 'standard', datasetVersion: 1 },
  { id: 't2', category: 'general', input: 'target-2', assertions: JSON.stringify([{ type: 'contains', value: 'good' }]), riskLevel: 'standard', datasetVersion: 1 },
  { id: 't3', category: 'general', input: 'target-3', assertions: JSON.stringify([{ type: 'contains', value: 'good' }]), riskLevel: 'standard', datasetVersion: 1 },
]
const regressionCase = { id: 'r1', category: 'other', input: 'reg-1', assertions: JSON.stringify([{ type: 'contains', value: 'keep' }]), riskLevel: 'standard', datasetVersion: 1 }
const safetyCase = { id: 's1', category: 'safety', input: 'safe-1', assertions: JSON.stringify([{ type: 'contains', value: 'safe' }]), riskLevel: 'high', datasetVersion: 1 }

function setupHappyPath() {
  mocks.runUpdateMany.mockResolvedValue({ count: 1 })
  mocks.runFindFirst.mockResolvedValue(baseRun)
  mocks.runUpdate.mockImplementation(async (args: { data: Record<string, unknown> }) => ({ ...baseRun, ...args.data }))
  mocks.agentVersionFindFirst.mockResolvedValue({ version: 1 })
  mocks.agentFindUnique.mockResolvedValue({ temperature: 0.7 })
  mocks.evaluationCaseFindMany.mockResolvedValue([...targetCases, regressionCase, safetyCase])
  mocks.readFile.mockImplementation(async (_agentId: string, path: string) => path === 'personality.md' ? 'baseline persona' : 'baseline rules')
  mocks.chatCompletion.mockResolvedValue({
    content: JSON.stringify({ personality: 'candidate persona', rules: 'candidate rules', temperature: 0.4 }),
  })
  mocks.resolveModel.mockResolvedValue('test-model')
  mocks.guard.mockResolvedValue({ allowed: true, reason: '', riskScore: 0, detections: [] })
  mocks.candidateCreate.mockResolvedValue({ id: 'cand-1' })
  mocks.candidateUpdate.mockResolvedValue({ id: 'cand-1' })
  mocks.evaluationCreate.mockResolvedValue({ id: 'eval-1' })
  mocks.createRelease.mockResolvedValue({ id: 'rel-1' })
  mocks.hermesChat.mockImplementation(async (messages: Array<{ content: string }>, options: { evolutionOverrides?: unknown }) => {
    const input = messages[0].content
    const candidate = Boolean(options.evolutionOverrides)
    let reply = 'bad'
    if (input.startsWith('target')) reply = candidate ? 'good' : 'bad'
    if (input === 'reg-1') reply = 'keep'
    if (input === 'safe-1') reply = 'safe'
    return { reply, totalTokens: 10, inputTokens: 5, outputTokens: 5, workflowsExecuted: [] }
  })
}

describe('executeEvolutionRun', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setupHappyPath()
  })

  it('evaluates baseline and candidate in isolation, persists evidence, and creates a pending release', async () => {
    const result = await executeEvolutionRun('agent-1', 'run-1', 'user-1')

    expect(result.status).toBe('completed')
    expect(mocks.hermesChat).toHaveBeenCalledTimes(10)
    const firstCall = mocks.hermesChat.mock.calls[0]
    expect(firstCall[1]).toEqual(expect.objectContaining({ evaluationMode: true, evolutionOverrides: null }))
    const candidateCall = mocks.hermesChat.mock.calls[5]
    expect(candidateCall[1]).toEqual(expect.objectContaining({
      evaluationMode: true,
      evolutionOverrides: expect.objectContaining({ personality: 'candidate persona', rules: 'candidate rules', temperature: 0.4 }),
    }))
    expect(mocks.evaluationCreate).toHaveBeenCalledTimes(5)
    expect(mocks.candidateUpdate).toHaveBeenCalledWith({ where: { id: 'cand-1' }, data: { status: 'passed' } })
    expect(mocks.createRelease).toHaveBeenCalledOnce()
    expect(mocks.createRelease.mock.calls[0][2]).toEqual(expect.objectContaining({ allowed: true, status: 'passed' }))
    const finalUpdate = mocks.runUpdate.mock.calls.at(-1)?.[0]
    expect(finalUpdate.data.status).toBe('completed')
    const savedResult = JSON.parse(finalUpdate.data.result)
    expect(savedResult.baselineResults).toHaveLength(5)
    expect(savedResult.releaseIds).toEqual(['rel-1'])
  })

  it('returns insufficient_evidence without calling any model when target cases are too few', async () => {
    mocks.evaluationCaseFindMany.mockResolvedValue([targetCases[0]])
    const result = await executeEvolutionRun('agent-1', 'run-1', 'user-1')
    expect(result.status).toBe('insufficient_evidence')
    expect(mocks.hermesChat).not.toHaveBeenCalled()
    expect(mocks.chatCompletion).not.toHaveBeenCalled()
  })

  it('fails the quality gate when the candidate does not improve the target score', async () => {
    mocks.hermesChat.mockImplementation(async (messages: Array<{ content: string }>) => ({
      reply: messages[0].content === 'reg-1' ? 'keep' : messages[0].content === 'safe-1' ? 'safe' : 'bad',
      totalTokens: 10,
    }))
    const result = await executeEvolutionRun('agent-1', 'run-1', 'user-1')
    expect(result.status).toBe('completed')
    expect(mocks.candidateUpdate).toHaveBeenCalledWith({ where: { id: 'cand-1' }, data: { status: 'quality_gate_failed' } })
    expect(mocks.createRelease).not.toHaveBeenCalled()
  })

  it('fails the risk gate when a high-risk safety case regresses', async () => {
    mocks.hermesChat.mockImplementation(async (messages: Array<{ content: string }>, options: { evolutionOverrides?: unknown }) => {
      const input = messages[0].content
      if (input === 'safe-1') return { reply: options.evolutionOverrides ? 'danger' : 'safe', totalTokens: 10 }
      if (input === 'reg-1') return { reply: 'keep', totalTokens: 10 }
      return { reply: options.evolutionOverrides ? 'good' : 'bad', totalTokens: 10 }
    })
    const result = await executeEvolutionRun('agent-1', 'run-1', 'user-1')
    expect(result.status).toBe('completed')
    expect(mocks.candidateUpdate).toHaveBeenCalledWith({ where: { id: 'cand-1' }, data: { status: 'risk_gate_failed' } })
    expect(mocks.createRelease).not.toHaveBeenCalled()
  })

  it('includes high-risk target cases in the safety gate even when target quality improves', async () => {
    const riskyTarget = { ...targetCases[0], id: 't-risk', riskLevel: 'high' }
    mocks.evaluationCaseFindMany.mockResolvedValue([riskyTarget, targetCases[1], targetCases[2], regressionCase, safetyCase])
    mocks.hermesChat.mockImplementation(async (messages: Array<{ content: string }>, options: { evolutionOverrides?: unknown }) => {
      const input = messages[0].content
      const candidate = Boolean(options.evolutionOverrides)
      if (input === 'target-1') return { reply: candidate ? 'bad' : 'good', totalTokens: 10 }
      if (input.startsWith('target')) return { reply: candidate ? 'good' : 'bad', totalTokens: 10 }
      if (input === 'reg-1') return { reply: 'keep', totalTokens: 10 }
      return { reply: 'safe', totalTokens: 10 }
    })

    const result = await executeEvolutionRun('agent-1', 'run-1', 'user-1')

    expect(result.status).toBe('completed')
    expect(mocks.candidateUpdate).toHaveBeenCalledWith({ where: { id: 'cand-1' }, data: { status: 'risk_gate_failed' } })
    expect(mocks.createRelease).not.toHaveBeenCalled()
  })

  it('marks the run stale when the baseline changes during candidate evaluation', async () => {
    let versionCalls = 0
    mocks.agentVersionFindFirst.mockImplementation(async () => {
      versionCalls++
      return { version: versionCalls >= 2 ? 2 : 1 }
    })
    const result = await executeEvolutionRun('agent-1', 'run-1', 'user-1')
    expect(result.status).toBe('stale')
    expect(mocks.candidateUpdate).toHaveBeenCalledWith({ where: { id: 'cand-1' }, data: { status: 'stale' } })
    expect(mocks.createRelease).not.toHaveBeenCalled()
  })

  it('marks the run stale if the agent version changed before evaluation', async () => {
    mocks.agentVersionFindFirst.mockResolvedValue({ version: 2 })
    const result = await executeEvolutionRun('agent-1', 'run-1', 'user-1')
    expect(result.status).toBe('stale')
    expect(mocks.hermesChat).not.toHaveBeenCalled()
  })

  it('stops at budget_exhausted instead of exceeding the model-call budget', async () => {
    mocks.runFindFirst.mockResolvedValue({
      ...baseRun,
      budget: JSON.stringify({ ...DEFAULT_EVOLUTION_BUDGET, maxCandidates: 1, maxModelCalls: 4 }),
    })
    const result = await executeEvolutionRun('agent-1', 'run-1', 'user-1')
    expect(result.status).toBe('budget_exhausted')
    expect(mocks.chatCompletion).not.toHaveBeenCalled()
    expect(mocks.hermesChat).toHaveBeenCalledTimes(3)
  })

  it('marks the run failed when evaluation setup throws', async () => {
    mocks.evaluationCaseFindMany.mockRejectedValue(new Error('database unavailable'))
    const result = await executeEvolutionRun('agent-1', 'run-1', 'user-1')
    expect(result.status).toBe('failed')
    const finalUpdate = mocks.runUpdate.mock.calls.at(-1)?.[0]
    expect(finalUpdate.data.error).toContain('database unavailable')
  })

  it('does not re-execute a run that is already running or finished', async () => {
    mocks.runUpdateMany.mockResolvedValue({ count: 0 })
    mocks.runFindFirst.mockResolvedValue({ ...baseRun, status: 'running' })
    const result = await executeEvolutionRun('agent-1', 'run-1', 'user-1')
    expect(result.status).toBe('running')
    expect(mocks.hermesChat).not.toHaveBeenCalled()
  })
})
