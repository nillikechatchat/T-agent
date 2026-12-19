import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  agentFindUnique: vi.fn(),
  agentUpdate: vi.fn(),
  agentVersionCreate: vi.fn(),
  dreamFindMany: vi.fn(),
  memoryFindMany: vi.fn(),
  chatCompletion: vi.fn(),
  resolveModel: vi.fn(),
  createEvaluationCandidate: vi.fn(),
  readFile: vi.fn(),
  writeFile: vi.fn(),
  ensureWorkspace: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    agent: { findUnique: mocks.agentFindUnique, update: mocks.agentUpdate },
    agentVersion: { create: mocks.agentVersionCreate },
    dream: { findMany: mocks.dreamFindMany },
    memory: { findMany: mocks.memoryFindMany },
  },
}))

vi.mock('@/lib/llm', () => ({
  chatCompletion: mocks.chatCompletion,
  resolveModel: mocks.resolveModel,
}))

vi.mock('@/lib/evolution/evaluation-dataset', () => ({
  createEvaluationCandidate: mocks.createEvaluationCandidate,
}))

vi.mock('@/lib/workspace', () => ({
  readFile: mocks.readFile,
  writeFile: mocks.writeFile,
  ensureWorkspace: mocks.ensureWorkspace,
}))

import { piEvolve } from '@/lib/pi-evolution'

describe('pi evolution safety boundary', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.agentFindUnique.mockResolvedValue({
      id: 'agent-1', name: 'Pi', type: 'pi', model: 'test-model', temperature: 0.6,
    })
    mocks.dreamFindMany.mockResolvedValue([])
    mocks.memoryFindMany.mockResolvedValue([])
    mocks.chatCompletion.mockResolvedValue({
      content: JSON.stringify({ score: 3, suggestion: 'verify facts first', shouldRefactor: true }),
    })
    mocks.resolveModel.mockResolvedValue('test-model')
    mocks.createEvaluationCandidate.mockResolvedValue({ id: 'cand-1' })
    mocks.readFile.mockRejectedValue(new Error('missing'))
    mocks.writeFile.mockResolvedValue(undefined)
    mocks.ensureWorkspace.mockResolvedValue('C:/workspace/agent-1')
  })

  it('records an evaluation candidate instead of directly rewriting agent configuration', async () => {
    await piEvolve('agent-1', 'What is the refund policy?', 'Wrong answer')

    expect(mocks.createEvaluationCandidate).toHaveBeenCalledWith(expect.objectContaining({
      agentId: 'agent-1',
      source: 'auto_score',
      inputSummary: 'What is the refund policy?',
      outcome: expect.objectContaining({ score: 3, suggestion: 'verify facts first' }),
    }))
    expect(mocks.agentUpdate).not.toHaveBeenCalled()
    expect(mocks.agentVersionCreate).not.toHaveBeenCalled()
  })
})
