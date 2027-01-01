import { beforeEach, describe, expect, it } from 'vitest'
import {
  agentNewDraftKey,
  clearChatDraft,
  conversationDraftKey,
  groupConversationDraftKey,
  groupNewDraftKey,
  isNewConversationDraftActive,
  makeChatDraftKey,
  readChatDraft,
  readChatGroupMode,
  readSelectedGroupConversationId,
  resetChatDraftCache,
  setNewConversationDraftActive,
  writeChatGroupMode,
  writeChatDraft,
  writeSelectedGroupConversationId,
} from '@/lib/chat-draft-cache'

beforeEach(() => {
  resetChatDraftCache()
})

describe('chat draft cache', () => {
  it('keeps conversation drafts separate from an agent new-conversation draft', () => {
    expect(makeChatDraftKey('agent-a', 'conv-1', false)).toBe(
      conversationDraftKey('conv-1')
    )
    expect(makeChatDraftKey('agent-a', null, true)).toBe(
      agentNewDraftKey('agent-a')
    )
    expect(makeChatDraftKey(null, 'conv-1', false)).toBeNull()
    expect(groupConversationDraftKey('group-1')).toBe('group:group-1')
    expect(groupNewDraftKey('agent-a')).toBe('group:agent-a:new')
  })

  it('restores typed input and clears it after send or deletion', () => {
    const key = conversationDraftKey('conv-1')
    writeChatDraft(key, '整理本周待办')
    expect(readChatDraft(key)).toBe('整理本周待办')

    writeChatDraft(key, '')
    expect(readChatDraft(key)).toBe('')

    writeChatDraft(key, '再次编辑')
    clearChatDraft(key)
    expect(readChatDraft(key)).toBe('')
  })

  it('remembers when an agent is in new-conversation draft mode', () => {
    setNewConversationDraftActive('agent-a', true)
    expect(isNewConversationDraftActive('agent-a')).toBe(true)
    expect(isNewConversationDraftActive('agent-b')).toBe(false)

    setNewConversationDraftActive('agent-a', false)
    expect(isNewConversationDraftActive('agent-a')).toBe(false)
  })

  it('keeps group mode and the active group conversation across chat remounts', () => {
    writeChatGroupMode(true)
    writeSelectedGroupConversationId('group-1')

    expect(readChatGroupMode()).toBe(true)
    expect(readSelectedGroupConversationId()).toBe('group-1')

    writeSelectedGroupConversationId(null)
    writeChatGroupMode(false)
    expect(readSelectedGroupConversationId()).toBeNull()
    expect(readChatGroupMode()).toBe(false)
  })
})
