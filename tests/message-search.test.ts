import { describe, expect, it } from 'vitest'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import {
  findMessageMatches,
  messageDomId,
  nextSearchMatchIndex,
} from '@/lib/message-search'

describe('message search', () => {
  const messages = [
    { id: 'm1', role: 'user', content: 'Hello World' },
    { id: 'm2', role: 'assistant', content: '这是关于 MoonBit 的说明', thinking: '需要检查 runtime 设计' },
    { id: 'm3', role: 'user', content: 'hello again' },
  ]

  it('matches content and thinking case-insensitively in order', () => {
    expect(findMessageMatches(messages, 'HELLO').map((match) => match.id)).toEqual(['m1', 'm3'])
    expect(findMessageMatches(messages, 'runtime').map((match) => match.field)).toEqual(['thinking'])
    expect(findMessageMatches(messages, 'MoonBit')[0].snippet).toContain('MoonBit')
  })

  it('returns empty results for blank queries and honours limits', () => {
    expect(findMessageMatches(messages, '   ')).toEqual([])
    expect(findMessageMatches(messages, 'hello', 1)).toHaveLength(1)
    expect(findMessageMatches(messages, 'hello', 0)).toEqual([])
  })

  it('cycles previous and next match indices', () => {
    expect(nextSearchMatchIndex(-1, 1, 3)).toBe(0)
    expect(nextSearchMatchIndex(-1, -1, 3)).toBe(2)
    expect(nextSearchMatchIndex(2, 1, 3)).toBe(0)
    expect(nextSearchMatchIndex(0, -1, 3)).toBe(2)
    expect(nextSearchMatchIndex(0, 1, 0)).toBe(-1)
  })

  it('produces stable DOM ids', () => {
    expect(messageDomId('msg:123-abc')).toBe('chat-message-msg_123-abc')
  })

  it('wires keyboard search and DOM anchors into the message list', async () => {
    const source = await readFile(
      path.join(process.cwd(), 'src', 'components', 'chat', 'message-list.tsx'),
      'utf8',
    )
    expect(source).toContain("event.key.toLowerCase() === 'f'")
    expect(source).toContain('scrollIntoView')
    expect(source).toContain('role="search"')
    expect(source).toContain('messageDomId(msg.id)')
  })
})
