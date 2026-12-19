import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  agentFindUnique: vi.fn(),
  agentUpdate: vi.fn(),
  agentVersionFindFirst: vi.fn(),
  agentVersionCreate: vi.fn(),
  agentVersionDeleteMany: vi.fn(),
  transaction: vi.fn(),
  readFile: vi.fn(),
  writeFile: vi.fn(),
  ensureWorkspace: vi.fn(),
  chatCompletion: vi.fn(),
  resolveModel: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    agent: { findUnique: mocks.agentFindUnique, update: mocks.agentUpdate },
    agentVersion: { findFirst: mocks.agentVersionFindFirst, create: mocks.agentVersionCreate, deleteMany: mocks.agentVersionDeleteMany },
    $transaction: mocks.transaction,
  },
}))

vi.mock('@/lib/workspace', () => ({
  ensureWorkspace: mocks.ensureWorkspace,
  readFile: mocks.readFile,
  writeFile: mocks.writeFile,
}))

vi.mock('@/lib/llm', () => ({ chatCompletion: mocks.chatCompletion, resolveModel: mocks.resolveModel }))

import { applyEvolutionCandidateConfig, restoreEvolutionVersion } from '@/lib/agent-config'

describe('evolution version persistence and rollback', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.transaction.mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) => callback({
      agent: { update: mocks.agentUpdate },
      agentVersion: { create: mocks.agentVersionCreate, deleteMany: mocks.agentVersionDeleteMany },
    }))
    mocks.writeFile.mockResolvedValue(undefined)
    mocks.readFile.mockResolvedValue('old file')
  })

  it('restores the complete snapshot including model, system prompt, capabilities, and tags', async () => {
    mocks.agentVersionFindFirst
      .mockResolvedValueOnce({
        agentId: 'agent-1', version: 2, name: 'Old Name', description: 'Old Description',
        systemPrompt: 'Old System Prompt', model: 'old-model', temperature: 0.3,
        capabilities: 'research', tags: 'stable', config: JSON.stringify({ personality: 'old persona', rules: 'old rules' }),
      })
      .mockResolvedValueOnce({ version: 5 })
    mocks.agentFindUnique.mockResolvedValue({
      id: 'agent-1', name: 'Current', description: 'Current', systemPrompt: 'Current Prompt',
      model: 'new-model', temperature: 0.8, capabilities: 'code', tags: 'new',
    })

    const restored = await restoreEvolutionVersion('agent-1', 2, 'rollback test')

    expect(restored).toBe(true)
    expect(mocks.agentUpdate).toHaveBeenCalledWith({
      where: { id: 'agent-1' },
      data: expect.objectContaining({
        name: 'Old Name', description: 'Old Description', systemPrompt: 'Old System Prompt',
        model: 'old-model', temperature: 0.3, capabilities: 'research', tags: 'stable',
      }),
    })
    expect(mocks.agentVersionCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ version: 6, note: expect.stringContaining('完整回滚到 v2') }),
    }))
    const createdConfig = JSON.parse(mocks.agentVersionCreate.mock.calls[0][0].data.config)
    expect(createdConfig).toEqual({ personality: 'old persona', rules: 'old rules' })
    expect(mocks.writeFile).toHaveBeenCalledWith('agent-1', 'personality.md', 'old persona')
    expect(mocks.writeFile).toHaveBeenCalledWith('agent-1', 'rules.md', 'old rules')
    expect(mocks.writeFile).toHaveBeenCalledWith('agent-1', 'system_prompt.md', 'Old System Prompt')
  })

  it('records the post-change temperature in the new version snapshot', async () => {
    mocks.agentFindUnique.mockResolvedValue({
      id: 'agent-1', name: 'Agent', description: 'Desc', systemPrompt: 'Prompt',
      model: 'test-model', temperature: 0.7, capabilities: '', tags: '',
    })
    mocks.agentVersionFindFirst.mockResolvedValue({ version: 1 })

    const version = await applyEvolutionCandidateConfig('agent-1', { personality: 'new persona', temperature: 0.4 }, 'rsi publish')

    expect(version).toBe(2)
    expect(mocks.agentVersionCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ version: 2, temperature: 0.4, config: JSON.stringify({ personality: 'new persona', rules: 'old file', temperature: 0.4 }) }),
    }))
    expect(mocks.agentUpdate).toHaveBeenCalledWith({ where: { id: 'agent-1' }, data: { temperature: 0.4 } })
    expect(mocks.writeFile).toHaveBeenCalledWith('agent-1', 'personality.md', 'new persona')
  })

  it('compensates the database and files when rollback file persistence fails', async () => {
    mocks.agentVersionFindFirst
      .mockResolvedValueOnce({
        agentId: 'agent-1', version: 2, name: 'Old Name', description: 'Old Description',
        systemPrompt: 'Old System Prompt', model: 'old-model', temperature: 0.3,
        capabilities: 'research', tags: 'stable', config: JSON.stringify({ personality: 'old persona', rules: 'old rules' }),
      })
      .mockResolvedValueOnce({ version: 5 })
    mocks.agentFindUnique.mockResolvedValue({
      id: 'agent-1', name: 'Current', description: 'Current', systemPrompt: 'Current Prompt',
      model: 'new-model', temperature: 0.8, capabilities: 'code', tags: 'new',
    })
    mocks.writeFile.mockRejectedValueOnce(new Error('disk full')).mockResolvedValue(undefined)

    await expect(restoreEvolutionVersion('agent-1', 2, 'rollback test')).rejects.toThrow('disk full')

    expect(mocks.agentVersionDeleteMany).toHaveBeenCalledWith({ where: { agentId: 'agent-1', version: 6 } })
    expect(mocks.agentUpdate).toHaveBeenLastCalledWith(expect.objectContaining({
      data: expect.objectContaining({ name: 'Current', model: 'new-model', temperature: 0.8 }),
    }))
    expect(mocks.writeFile).toHaveBeenCalledWith('agent-1', 'personality.md', 'old file')
    expect(mocks.writeFile).toHaveBeenCalledWith('agent-1', 'system_prompt.md', 'old file')
  })
})
