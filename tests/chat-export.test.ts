import { describe, expect, it } from 'vitest'
import {
  makeConversationFilename,
  renderConversationMarkdown,
  renderGroupConversationMarkdown,
} from '@/lib/chat-export'

const baseConversation = {
  id: 'conv-1',
  title: '周报/复盘',
  createdAt: '2027-01-01T00:00:00.000Z',
  updatedAt: '2027-01-01T01:00:00.000Z',
}

describe('chat export markdown', () => {
  it('renders single conversation messages with role labels and metadata', () => {
    const markdown = renderConversationMarkdown(
      { ...baseConversation, agentName: 'Atlas' },
      [
        {
          id: 'm1',
          role: 'user',
          content: '整理本周进展',
          createdAt: '2027-01-01T00:10:00.000Z',
        },
        {
          id: 'm2',
          role: 'assistant',
          content: '已完成。',
          createdAt: '2027-01-01T00:11:00.000Z',
        },
      ]
    )

    expect(markdown).toContain('# 周报/复盘')
    expect(markdown).toContain('- 智能体：Atlas')
    expect(markdown).toContain('## 用户')
    expect(markdown).toContain('## 智能体')
    expect(markdown).toContain('整理本周进展')
  })

  it('renders group messages with agent attribution and empty-state text', () => {
    const markdown = renderGroupConversationMarkdown(
      { ...baseConversation, title: '协作群' },
      '研究小组',
      [
        {
          id: 'm1',
          role: 'assistant',
          content: '我来分析。',
          agentId: 'a1',
          agentName: 'Scholar',
          createdAt: '2027-01-01T00:10:00.000Z',
        },
      ]
    )
    expect(markdown).toContain('- 群聊说明：研究小组')
    expect(markdown).toContain('## 智能体 Scholar')
    expect(markdown).toContain('我来分析。')

    const empty = renderGroupConversationMarkdown(
      { ...baseConversation, title: '空群聊' },
      '',
      []
    )
    expect(empty).toContain('_该群聊暂无消息。_')
  })

  it('creates a safe markdown filename from conversation titles', () => {
    expect(makeConversationFilename('周报/复盘: 2027?')).toBe('周报 复盘 2027.md')
    expect(makeConversationFilename('   ')).toBe('conversation.md')
  })
})
