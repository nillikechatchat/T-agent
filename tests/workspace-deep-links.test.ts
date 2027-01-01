import { describe, expect, it } from 'vitest'
import {
  buildConversationDeepLink,
  buildViewDeepLink,
  readConversationDeepLink,
  readDeepLinkView,
} from '@/lib/workspace-deep-links'

describe('workspace deep links', () => {
  it('reads and trims a conversation id from the query string', () => {
    expect(readConversationDeepLink('?view=chat&conversation=conv-1')).toBe('conv-1')
    expect(readConversationDeepLink('?conversation=%20conv-2%20')).toBe('conv-2')
    expect(readConversationDeepLink('?conversation=')).toBeNull()
    expect(readConversationDeepLink('')).toBeNull()
  })

  it('writes and clears the conversation id while preserving other params', () => {
    expect(buildConversationDeepLink('?view=chat', 'conv-1')).toBe(
      '?view=chat&conversation=conv-1'
    )
    expect(buildConversationDeepLink('?view=chat&conversation=conv-1', null)).toBe(
      '?view=chat'
    )
    expect(buildConversationDeepLink('', 'conv-1')).toBe('?conversation=conv-1')
  })

  it('reads the view key from a deep link', () => {
    expect(readDeepLinkView('?view=settings&tab=audit')).toBe('settings')
    expect(readDeepLinkView('?view=%20chat%20')).toBe('chat')
    expect(readDeepLinkView('')).toBeNull()
  })

  it('builds view deep links and drops parameters owned by other views', () => {
    expect(buildViewDeepLink('', 'chat')).toBe('?view=chat')
    expect(buildViewDeepLink('?view=settings&tab=audit', 'chat')).toBe('?view=chat')
    expect(buildViewDeepLink('?view=chat&conversation=conv-1', 'settings')).toBe(
      '?view=settings'
    )
    expect(buildViewDeepLink('?view=settings&tab=audit', null)).toBe('')
  })
})
