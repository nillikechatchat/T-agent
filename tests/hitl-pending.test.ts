import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import {
  buildPendingApprovalNotification,
  listPendingHitlApprovals,
} from '@/lib/hitl-pending'

const session = vi.fn()

vi.mock('@/lib/session-guard', () => ({
  requireSession: (...args: unknown[]) => session(...args),
}))

import { GET } from '@/app/api/hitl/pending/route'

const snapshotRow = {
  id: 'snap-1',
  agentId: 'agent-1',
  conversationId: 'conv-1',
  pendingToolCall: JSON.stringify({
    name: 'run_shell',
    args: { command: 'ls -la' },
    callId: 'call-1',
  }),
  approvalLevel: 'high',
  status: 'pending',
  toolTurn: 2,
  createdAt: new Date('2027-01-01T00:00:00.000Z'),
  expiresAt: new Date('2027-01-01T00:10:00.000Z'),
}

describe('pending HITL approvals', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    session.mockResolvedValue({ ok: true, userId: 'user-1', role: 'user' })
    vi.mocked(db.conversation.findMany).mockResolvedValue([{ id: 'conv-1' }] as never)
    vi.mocked(db.approvalSnapshot.findMany).mockResolvedValue([snapshotRow] as never)
    vi.mocked(db.agent.findMany).mockResolvedValue([{ id: 'agent-1', name: '代码助手' }] as never)
  })

  it('scopes non-admin approvals to the user conversations', async () => {
    const approvals = await listPendingHitlApprovals({
      userId: 'user-1',
      role: 'user',
      conversationId: 'conv-1',
      limit: 999,
    })

    expect(db.conversation.findMany).toHaveBeenCalledWith({
      where: { createdBy: 'user-1', id: 'conv-1' },
      select: { id: true },
    })
    expect(db.approvalSnapshot.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        status: 'pending',
        conversationId: { in: ['conv-1'] },
      }),
      take: 50,
    }))
    expect(approvals).toEqual([
      expect.objectContaining({
        id: 'snap-1',
        agentName: '代码助手',
        approvalLevel: 'high',
        pendingToolCall: {
          name: 'run_shell',
          args: { command: 'ls -la' },
          callId: 'call-1',
        },
      }),
    ])
  })

  it('returns early when the user owns no matching conversation', async () => {
    vi.mocked(db.conversation.findMany).mockResolvedValue([] as never)

    await expect(listPendingHitlApprovals({
      userId: 'user-1',
      role: 'user',
    })).resolves.toEqual([])
    expect(db.approvalSnapshot.findMany).not.toHaveBeenCalled()
  })

  it('builds an actionable chat notification for a pending approval', () => {
    const notification = buildPendingApprovalNotification({
      ...snapshotRow,
      agentName: '代码助手',
      pendingToolCall: {
        name: 'run_shell',
        args: { command: 'ls -la' },
        callId: 'call-1',
      },
    })

    expect(notification).toMatchObject({
      id: 'hitl-snap-1',
      type: 'alert',
      title: '工具调用待审批 · run_shell',
      severity: 'warning',
      actionView: 'chat',
      actionId: 'conv-1',
      agentId: 'agent-1',
    })
    expect(notification.desc).toContain('代码助手')
    expect(notification.desc).toContain('HIGH')
  })

  it('exposes conversation filtering through the pending approval route', async () => {
    const response = await GET(new NextRequest(
      'http://localhost/api/hitl/pending?conversationId=conv-1'
    ))
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.snapshots).toHaveLength(1)
    expect(body.snapshots[0]).toMatchObject({
      id: 'snap-1',
      conversationId: 'conv-1',
      pendingToolCall: { name: 'run_shell' },
    })
  })
})
