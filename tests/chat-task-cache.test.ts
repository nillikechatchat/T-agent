import { beforeEach, describe, expect, it } from 'vitest'
import {
  cacheChatTask,
  clearCachedChatTask,
  readCachedChatTask,
  resetChatTaskCache,
  restoreChatMessages,
  shouldShowResumableTask,
} from '@/lib/chat-task-cache'
import type { Message } from '@/components/chat/types'

beforeEach(() => {
  resetChatTaskCache()
})

describe('chat task cache', () => {
  it('caches and clears tasks by conversation id', () => {
    cacheChatTask({
      conversationId: 'conv-1',
      agentId: 'agent-1',
      messages: [{ id: 'm1', role: 'user', content: '帮我总结', createdAt: '2027-01-01T00:00:00.000Z' }],
      input: '继续补充',
    })
    const cached = readCachedChatTask('conv-1')
    expect(cached?.agentId).toBe('agent-1')
    expect(cached?.messages[0]?.content).toBe('帮我总结')
    expect(cached?.input).toBe('继续补充')

    clearCachedChatTask('conv-1')
    expect(readCachedChatTask('conv-1')).toBeNull()
  })

  it('ignores empty conversation or agent ids', () => {
    cacheChatTask({ conversationId: '', agentId: 'agent-1', messages: [] })
    cacheChatTask({ conversationId: 'conv-1', agentId: '', messages: [] })
    expect(readCachedChatTask('')).toBeNull()
  })

  it('returns null for unknown conversation', () => {
    expect(readCachedChatTask('conv-missing')).toBeNull()
    expect(readCachedChatTask(null)).toBeNull()
    expect(readCachedChatTask(undefined)).toBeNull()
  })
})

describe('restoreChatMessages', () => {
  const serverHistory: Message[] = [
    { id: 'm1', role: 'user', content: '第一轮问题', createdAt: '2027-01-01T00:00:00.000Z' },
    { id: 'm2', role: 'assistant', content: '第一轮回答', createdAt: '2027-01-01T00:00:01.000Z' },
  ]

  it('falls back to server history when no cache exists', () => {
    const restored = restoreChatMessages({ history: serverHistory, cached: null })
    expect(restored.messages).toEqual(serverHistory)
    expect(restored.hasUnfinishedTask).toBe(false)
    expect(shouldShowResumableTask(restored)).toBe(false)
  })

  it('falls back to server history when cache has no messages', () => {
    const restored = restoreChatMessages({
      history: serverHistory,
      cached: {
        conversationId: 'conv-1',
        agentId: 'agent-1',
        messages: [],
        updatedAt: '2027-01-01T00:00:00.000Z',
      },
    })
    expect(restored.messages).toEqual(serverHistory)
    expect(restored.hasUnfinishedTask).toBe(false)
  })

  it('falls back to server history when cache has no unfinished task', () => {
    const restored = restoreChatMessages({
      history: serverHistory,
      cached: {
        conversationId: 'conv-1',
        agentId: 'agent-1',
        messages: [
          { id: 'm1', role: 'user', content: '第一轮问题', createdAt: '2027-01-01T00:00:00.000Z' },
          { id: 'm2', role: 'assistant', content: '第一轮回答', createdAt: '2027-01-01T00:00:01.000Z' },
        ],
        updatedAt: '2027-01-01T00:00:01.000Z',
      },
    })
    expect(restored.messages).toEqual(serverHistory)
    expect(restored.hasUnfinishedTask).toBe(false)
  })

  it('merges cached unfinished suffix with server history and surfaces preview', () => {
    const restored = restoreChatMessages({
      history: serverHistory,
      cached: {
        conversationId: 'conv-1',
        agentId: 'agent-1',
        messages: [
          ...serverHistory,
          { id: 'm3', role: 'user', content: '第二轮未完成问题', createdAt: '2027-01-01T00:00:02.000Z' },
          { id: 'm4', role: 'assistant', content: '生成中…', isStreaming: true, createdAt: '2027-01-01T00:00:03.000Z' },
        ],
        updatedAt: '2027-01-01T00:00:03.000Z',
      },
    })
    expect(restored.hasUnfinishedTask).toBe(true)
    expect(shouldShowResumableTask(restored)).toBe(true)
    expect(restored.preview).toBe('第二轮未完成问题')
    expect(restored.messages.map((m) => m.id)).toEqual(['m1', 'm2', 'm3', 'm4'])
    expect(restored.messages[3]?.isStreaming).toBe(true)
  })

  it('treats a trailing empty assistant reply as unfinished when the server history is empty', () => {
    const restored = restoreChatMessages({
      history: [],
      cached: {
        conversationId: 'conv-1',
        agentId: 'agent-1',
        messages: [
          { id: 'm1', role: 'user', content: '任务', createdAt: '2027-01-01T00:00:00.000Z' },
          { id: 'm2', role: 'assistant', content: '', createdAt: '2027-01-01T00:00:01.000Z' },
        ],
        updatedAt: '2027-01-01T00:00:01.000Z',
      },
    })
    expect(restored.hasUnfinishedTask).toBe(true)
    expect(restored.messages[1]?.isStreaming).toBe(true)
    expect(restored.preview).toBe('任务')
  })

  it('keeps completed history when cache has no streaming suffix', () => {
    const restored = restoreChatMessages({
      history: serverHistory,
      cached: {
        conversationId: 'conv-1',
        agentId: 'agent-1',
        messages: [
          { id: 'm1', role: 'user', content: '第一轮问题', createdAt: '2027-01-01T00:00:00.000Z' },
          { id: 'm2', role: 'assistant', content: '第一轮回答', createdAt: '2027-01-01T00:00:01.000Z' },
        ],
        updatedAt: '2027-01-01T00:00:01.000Z',
      },
    })
    expect(restored.hasUnfinishedTask).toBe(false)
    expect(shouldShowResumableTask(restored)).toBe(false)
  })
})
