import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  getMemoryBlocks: vi.fn(),
  upsertMemoryBlock: vi.fn(),
  deleteMemoryBlock: vi.fn(),
  chatCompletion: vi.fn(),
  resolveModel: vi.fn(),
}))

vi.mock('@/lib/memory-blocks', () => ({
  getMemoryBlocks: mocks.getMemoryBlocks,
  upsertMemoryBlock: mocks.upsertMemoryBlock,
  deleteMemoryBlock: mocks.deleteMemoryBlock,
  MAX_BLOCK_CHARS: 2000,
}))
vi.mock('@/lib/llm', () => ({
  chatCompletion: mocks.chatCompletion,
  resolveModel: mocks.resolveModel,
}))

import {
  applyMemoryCuration,
  suggestMemoryCuration,
} from '@/lib/personal-memory-curation'

const BLOCKS = [
  { label: 'user_prefs', content: '偏好简洁回复，先给结论', pinned: true, version: 3 },
  { label: 'communication_style', content: '回复要短', pinned: true, version: 1 },
  { label: 'old_project', content: '', pinned: true, version: 1 },
]

describe('personal memory curation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.resolveModel.mockResolvedValue('test-model')
    mocks.getMemoryBlocks.mockResolvedValue(BLOCKS)
    mocks.upsertMemoryBlock.mockResolvedValue({ label: 'user_prefs', version: 4 })
    mocks.deleteMemoryBlock.mockResolvedValue(true)
  })

  it('returns empty result when there are no blocks', async () => {
    mocks.getMemoryBlocks.mockResolvedValue([])
    const result = await suggestMemoryCuration('personal-1')
    expect(result.suggestions).toEqual([])
    expect(result.reason).toContain('没有常驻记忆块')
    expect(mocks.chatCompletion).not.toHaveBeenCalled()
  })

  it('parses model curation suggestions and drops unknown labels', async () => {
    mocks.chatCompletion.mockResolvedValue({
      content: JSON.stringify({
        suggestions: [
          {
            action: 'merge',
            labels: ['user_prefs', 'communication_style'],
            content: '偏好简洁回复，先给结论，回复要短。',
            reason: '两个块内容重叠',
          },
          {
            action: 'delete',
            labels: ['unknown_label'],
            content: '',
            reason: '不存在的块',
          },
        ],
      }),
    })

    const result = await suggestMemoryCuration('personal-1')

    expect(result.suggestions).toHaveLength(1)
    expect(result.suggestions[0]).toEqual(expect.objectContaining({
      action: 'merge',
      labels: ['user_prefs', 'communication_style'],
    }))
    expect(result.suggestions[0].content).toContain('先给结论')
  })

  it('falls back to deterministic suggestions when the model is unavailable', async () => {
    mocks.chatCompletion.mockRejectedValue(new Error('model down'))

    const result = await suggestMemoryCuration('personal-1')

    expect(result.suggestions.map((item) => item.action)).toContain('delete')
    expect(result.reason).toContain('规则型')
  })

  it('applies a merge suggestion by writing the target and deleting the rest', async () => {
    const result = await applyMemoryCuration('personal-1', {
      id: 'merge:user_prefs|communication_style',
      action: 'merge',
      labels: ['user_prefs', 'communication_style'],
      content: '偏好简洁回复，先给结论。',
      reason: '合并重复块',
    }, 'user-1')

    expect(result).toEqual({ applied: true, labels: ['user_prefs', 'communication_style'] })
    expect(mocks.upsertMemoryBlock).toHaveBeenCalledWith(expect.objectContaining({
      agentId: 'personal-1',
      label: 'user_prefs',
      content: '偏好简洁回复，先给结论。',
      updatedBy: 'user-1',
    }))
    expect(mocks.deleteMemoryBlock).toHaveBeenCalledWith('personal-1', 'communication_style')
  })

  it('applies a delete suggestion without writing content', async () => {
    const result = await applyMemoryCuration('personal-1', {
      id: 'delete:old_project',
      action: 'delete',
      labels: ['old_project'],
      content: '',
      reason: '空块',
    })

    expect(result).toEqual({ applied: true, labels: ['old_project'] })
    expect(mocks.upsertMemoryBlock).not.toHaveBeenCalled()
    expect(mocks.deleteMemoryBlock).toHaveBeenCalledWith('personal-1', 'old_project')
  })

  it('reports no change for unknown labels', async () => {
    const result = await applyMemoryCuration('personal-1', {
      id: 'trim:missing',
      action: 'trim',
      labels: ['missing'],
      content: '新内容',
      reason: '',
    })

    expect(result).toEqual({ applied: false, labels: [] })
    expect(mocks.upsertMemoryBlock).not.toHaveBeenCalled()
  })
})
