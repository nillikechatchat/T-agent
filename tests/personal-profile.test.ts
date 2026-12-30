import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  traceFindMany: vi.fn(),
  getMemoryBlock: vi.fn(),
  chatCompletion: vi.fn(),
  resolveModel: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    executionTrace: { findMany: mocks.traceFindMany },
  },
}))
vi.mock('@/lib/llm', () => ({
  chatCompletion: mocks.chatCompletion,
  resolveModel: mocks.resolveModel,
}))
vi.mock('@/lib/memory-blocks', () => ({
  getMemoryBlock: mocks.getMemoryBlock,
  MAX_BLOCK_CHARS: 2000,
}))

import { suggestProfileUpdates } from '@/lib/personal-profile'

function correction(content: string) {
  return {
    id: `trace-${content}`,
    userInput: '帮我写一封邮件',
    finalReply: '好的',
    correctionText: content,
    createdAt: new Date('2026-12-29T08:00:00.000Z'),
  }
}

describe('personal profile suggestions', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.resolveModel.mockResolvedValue('test-model')
    mocks.getMemoryBlock.mockResolvedValue({ content: '偏好简洁回复' })
  })

  it('requires at least three explicit corrections', async () => {
    mocks.traceFindMany.mockResolvedValue([correction('更简洁'), correction('不要用敬语')])
    const result = await suggestProfileUpdates('personal-1')
    expect(result.suggestions).toEqual([])
    expect(result.evidenceCount).toBe(2)
    expect(result.reason).toContain('至少需要 3 条')
    expect(mocks.chatCompletion).not.toHaveBeenCalled()
  })

  it('parses model suggestions and filters already known preferences', async () => {
    mocks.traceFindMany.mockResolvedValue([
      correction('回复更简洁'),
      correction('不要写长段落'),
      correction('直接说结论'),
    ])
    mocks.chatCompletion.mockResolvedValue({
      content: JSON.stringify({
        suggestions: [
          {
            label: 'communication_style',
            content: '偏好先给结论，再用短段落补充。',
            reason: '多次要求简洁直接',
            confidence: 0.86,
          },
          {
            label: 'user_prefs',
            content: '偏好简洁回复',
            reason: '重复',
            confidence: 0.9,
          },
        ],
      }),
    })

    const result = await suggestProfileUpdates('personal-1')

    expect(result.suggestions).toHaveLength(1)
    expect(result.suggestions[0]).toEqual(expect.objectContaining({
      label: 'communication_style',
      confidence: 0.86,
      evidenceCount: 3,
    }))
    expect(result.suggestions[0].content).toContain('先给结论')
    expect(result.suggestions[0].evidence).toHaveLength(3)
    expect(result.suggestions[0].evidence[0]).toEqual(expect.objectContaining({
      traceId: 'trace-回复更简洁',
      userInput: '帮我写一封邮件',
      assistantReply: '好的',
      correction: '回复更简洁',
      createdAt: '2026-12-29T08:00:00.000Z',
    }))
  })

  it('returns no suggestions when the model output is invalid', async () => {
    mocks.traceFindMany.mockResolvedValue([
      correction('更简洁'),
      correction('不要敬语'),
      correction('直接结论'),
    ])
    mocks.chatCompletion.mockResolvedValue({ content: 'not-json' })
    const result = await suggestProfileUpdates('personal-1')
    expect(result.suggestions).toEqual([])
    expect(result.reason).toContain('没有发现')
  })
})
