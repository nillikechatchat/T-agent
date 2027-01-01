import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  conversationFindUnique: vi.fn(),
  groupFindUnique: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({
  requireSession: mocks.requireSession,
}))
vi.mock('@/lib/db', () => ({
  db: {
    conversation: { findUnique: mocks.conversationFindUnique },
    groupConversation: { findUnique: mocks.groupFindUnique },
    agent: { findMany: vi.fn() },
    groupMessage: { findMany: vi.fn() },
  },
}))

import { GET as exportConversation } from '@/app/api/conversations/[id]/export/route'
import { GET as exportGroupConversation } from '@/app/api/group-chat/[id]/export/route'

function request(url: string) {
  return new NextRequest(url, { method: 'GET' })
}

describe('conversation export routes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({
      ok: true,
      userId: 'user-1',
      role: 'user',
    })
    mocks.conversationFindUnique.mockResolvedValue({
      id: 'conv-1',
      title: '周报/复盘',
      createdBy: 'user-1',
      createdAt: new Date('2027-01-01T00:00:00.000Z'),
      updatedAt: new Date('2027-01-01T01:00:00.000Z'),
      agent: { name: 'Atlas' },
      messages: [
        {
          id: 'm1',
          role: 'user',
          content: '整理本周进展',
          createdAt: new Date('2027-01-01T00:10:00.000Z'),
        },
      ],
    })
    mocks.groupFindUnique.mockResolvedValue({
      id: 'group-1',
      title: '协作群',
      description: '研究小组',
      createdBy: 'user-1',
      createdAt: new Date('2027-01-01T00:00:00.000Z'),
      updatedAt: new Date('2027-01-01T01:00:00.000Z'),
      messages: [
        {
          id: 'm1',
          role: 'assistant',
          content: '我来分析。',
          agentId: 'a1',
          agentName: 'Scholar',
          createdAt: new Date('2027-01-01T00:10:00.000Z'),
        },
      ],
    })
  })

  it('exports a single conversation as a markdown attachment', async () => {
    const res = await exportConversation(
      request('http://localhost/api/conversations/conv-1/export'),
      { params: Promise.resolve({ id: 'conv-1' }) }
    )
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toContain('text/markdown')
    expect(res.headers.get('Content-Disposition')).toContain('attachment')
    const body = await res.text()
    expect(body).toContain('# 周报/复盘')
    expect(body).toContain('整理本周进展')
  })

  it('exports a group conversation as a markdown attachment', async () => {
    const res = await exportGroupConversation(
      request('http://localhost/api/group-chat/group-1/export'),
      { params: Promise.resolve({ id: 'group-1' }) }
    )
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toContain('text/markdown')
    const body = await res.text()
    expect(body).toContain('## 智能体 Scholar')
    expect(body).toContain('我来分析。')
  })

  it('rejects export when the conversation belongs to another user', async () => {
    mocks.conversationFindUnique.mockResolvedValue({
      id: 'conv-1',
      title: '别人的会话',
      createdBy: 'user-2',
      createdAt: new Date(),
      updatedAt: new Date(),
      agent: null,
      messages: [],
    })
    const res = await exportConversation(
      request('http://localhost/api/conversations/conv-1/export'),
      { params: Promise.resolve({ id: 'conv-1' }) }
    )
    expect(res.status).toBe(403)
  })
})
