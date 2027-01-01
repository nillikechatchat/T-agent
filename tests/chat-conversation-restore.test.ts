import { describe, expect, it } from 'vitest'
import {
  resolveRestoredConversationId,
  shouldResetChatForAgent,
  sortConversationsForRestore,
} from '@/lib/chat-conversation-restore'

const conversations = [{ id: 'conv-recent' }, { id: 'conv-older' }]

describe('chat conversation restore', () => {
  it('keeps the previously selected conversation when it still belongs to the agent', () => {
    expect(
      resolveRestoredConversationId(conversations, 'conv-older')
    ).toBe('conv-older')
  })

  it('falls back to the most recent conversation when nothing is selected', () => {
    expect(resolveRestoredConversationId(conversations, null)).toBe(
      'conv-recent'
    )
    expect(resolveRestoredConversationId([], null)).toBeNull()
  })

  it('clears a stale selection that no longer belongs to the current agent', () => {
    expect(
      resolveRestoredConversationId(conversations, 'conv-deleted')
    ).toBeNull()
  })

  it('does not reset chat state while the initial agent list is loading', () => {
    expect(shouldResetChatForAgent(null, null)).toBe(false)
    expect(shouldResetChatForAgent(null, 'agent-a')).toBe(false)
    expect(shouldResetChatForAgent('agent-a', 'agent-a')).toBe(false)
  })

  it('resets chat state only when the active agent actually changes', () => {
    expect(shouldResetChatForAgent('agent-a', 'agent-b')).toBe(true)
  })

  it('sorts pinned conversations before recent conversations', () => {
    const sorted = sortConversationsForRestore([
      { id: 'recent', pinned: false, updatedAt: '2027-01-03T00:00:00.000Z' },
      { id: 'old-pinned', pinned: true, updatedAt: '2027-01-01T00:00:00.000Z' },
      { id: 'older-unpinned', pinned: false, updatedAt: '2027-01-02T00:00:00.000Z' },
    ])

    expect(sorted.map((item) => item.id)).toEqual([
      'old-pinned',
      'recent',
      'older-unpinned',
    ])
  })
})
