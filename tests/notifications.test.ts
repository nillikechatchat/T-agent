import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { getDismissedNotifications } from '@/lib/notifications'
import { GET } from '@/app/api/notifications/route'

const session = vi.fn()

vi.mock('@/lib/session-guard', () => ({
  requireSession: (...args: unknown[]) => session(...args),
}))

describe('notification isolation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    session.mockResolvedValue({ ok: true, userId: 'user-1', role: 'user' })
    vi.mocked(db.task.findMany).mockResolvedValue([])
    vi.mocked(db.agentRun.findMany).mockResolvedValue([])
    vi.mocked(db.conversation.findMany).mockResolvedValue([])
    vi.mocked(db.agent.count).mockResolvedValue(0)
    vi.mocked(db.task.count).mockResolvedValue(0)
    vi.mocked(db.agentRun.count).mockResolvedValue(0)
    vi.mocked(db.taskLoop.findFirst).mockResolvedValue(null)
    vi.mocked(db.setting.findMany).mockResolvedValue([])
    vi.mocked(db.approvalSnapshot.findMany).mockResolvedValue([])
  })

  it('requires a session and scopes every aggregate to the user agents', async () => {
    session.mockResolvedValue({
      ok: false,
      response: new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 }),
    })
    const unauthenticated = await GET(new NextRequest('http://localhost/api/notifications'))
    expect(unauthenticated.status).toBe(401)

    session.mockResolvedValue({ ok: true, userId: 'user-1', role: 'user' })
    vi.mocked(db.setting.findUnique).mockResolvedValue(null)
    const response = await GET(new NextRequest('http://localhost/api/notifications'))
    expect(response.status).toBe(200)

    for (const finder of [db.task.findMany, db.agentRun.findMany, db.conversation.findMany]) {
      expect(finder).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({ agent: { createdBy: 'user-1' } }),
      }))
    }
    expect(db.setting.findUnique).toHaveBeenCalledWith({
      where: { key: 'notifications.dismissed:user-1' },
    })
  })

  it('parses only valid per-user dismissed ids', async () => {
    vi.mocked(db.setting.findUnique).mockResolvedValue({
      value: JSON.stringify(['task-1', 42, null]),
    } as never)
    await expect(getDismissedNotifications('user-1')).resolves.toEqual(['task-1'])

    vi.mocked(db.setting.findUnique).mockResolvedValue({ value: 'not-json' } as never)
    await expect(getDismissedNotifications('user-1')).resolves.toEqual([])
  })

  it('surfaces quota-paused loops as plan recovery actions', async () => {
    vi.mocked(db.taskLoop.findFirst).mockResolvedValue({
      id: 'loop-1',
      initialInput: '整理本周销售线索并推进重点客户跟进',
      updatedAt: new Date('2027-01-01T00:00:00.000Z'),
    } as never)

    const response = await GET(new NextRequest('http://localhost/api/notifications'))
    expect(response.status).toBe(200)
    const body = await response.json()

    expect(db.taskLoop.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        createdBy: 'user-1',
        status: 'paused',
        result: { contains: '[配额不足' },
      }),
    }))
    expect(body.notifications).toContainEqual(expect.objectContaining({
      id: 'quota-paused-loop-1',
      type: 'billing',
      title: '任务已因额度不足暂停',
      actionView: 'plans',
    }))
  })

  it('surfaces trial conversion alerts for the current user', async () => {
    vi.mocked(db.setting.findMany).mockResolvedValue([
      {
        key: 'subscription:u1',
        value: JSON.stringify({
          userId: 'user-1',
          planId: 'pro',
          status: 'trialing',
          currentPeriodEnd: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
        }),
      },
      {
        key: 'subscription:u2',
        value: JSON.stringify({
          userId: 'u2',
          planId: 'pro',
          status: 'trialing',
          currentPeriodEnd: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
        }),
      },
    ] as never)

    const response = await GET(new NextRequest('http://localhost/api/notifications'))
    expect(response.status).toBe(200)
    const body = await response.json()

    expect(body.notifications).toContainEqual(expect.objectContaining({
      type: 'billing',
      title: '免费试用即将结束 · pro',
      actionView: 'plans',
    }))
    expect(body.notifications.filter((item: { id: string }) => item.id.startsWith('trial-conversion-u2'))).toHaveLength(0)
  })

  it('distinguishes subscriptions whose auto-renew was turned off', async () => {
    vi.mocked(db.setting.findMany).mockResolvedValue([
      {
        key: 'subscription:user-1',
        value: JSON.stringify({
          userId: 'user-1',
          planId: 'pro',
          status: 'active',
          cancelAtPeriodEnd: true,
          currentPeriodEnd: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString(),
        }),
      },
    ] as never)

    const response = await GET(new NextRequest('http://localhost/api/notifications'))
    expect(response.status).toBe(200)
    const body = await response.json()

    expect(body.notifications).toContainEqual(expect.objectContaining({
      type: 'billing',
      title: '订阅即将到期且不会自动续费 · pro',
      actionView: 'plans',
    }))
  })

  it('surfaces Stripe payment failure alerts with a plan recovery action', async () => {
    vi.mocked(db.setting.findMany).mockResolvedValue([
      {
        key: 'billing-alert:user-1:sub_1',
        value: JSON.stringify({
          id: 'billing-alert:user-1:sub_1',
          provider: 'stripe',
          type: 'payment_failed',
          userId: 'user-1',
          subscriptionId: 'sub_1',
          invoiceId: 'in_1',
          amount: 39,
          message: 'Stripe 自动续费扣款失败，请检查支付方式或余额',
          status: 'open',
          createdAt: '2027-01-01T00:00:00.000Z',
          updatedAt: '2027-01-01T00:00:00.000Z',
        }),
      },
    ] as never)

    const response = await GET(new NextRequest('http://localhost/api/notifications'))
    expect(response.status).toBe(200)
    const body = await response.json()

    expect(body.notifications).toContainEqual(expect.objectContaining({
      id: 'billing-alert:user-1:sub_1',
      type: 'billing',
      title: '订阅续费扣款失败',
      severity: 'error',
      actionView: 'plans',
      desc: expect.stringContaining('请尽快更新支付方式'),
    }))
  })

  it('surfaces pending tool approvals as actionable chat notifications', async () => {
    vi.mocked(db.conversation.findMany).mockImplementation((args: unknown) => {
      const select = (args as { select?: { id?: boolean } })?.select
      return Promise.resolve(select?.id ? [{ id: 'conv-1' }] : []) as never
    })
    vi.mocked(db.approvalSnapshot.findMany).mockResolvedValue([
      {
        id: 'snap-1',
        agentId: 'agent-1',
        conversationId: 'conv-1',
        pendingToolCall: JSON.stringify({ name: 'run_shell', args: { command: 'rm -rf /tmp/demo' } }),
        approvalLevel: 'high',
        status: 'pending',
        toolTurn: 1,
        createdAt: new Date('2027-01-01T00:00:00.000Z'),
        expiresAt: new Date(Date.now() + 60_000),
      },
    ] as never)
    vi.mocked(db.agent.findMany).mockResolvedValue([
      { id: 'agent-1', name: '代码助手' },
    ] as never)

    const response = await GET(new NextRequest('http://localhost/api/notifications'))
    expect(response.status).toBe(200)
    const body = await response.json()

    expect(body.notifications).toContainEqual(expect.objectContaining({
      id: 'hitl-snap-1',
      type: 'alert',
      title: '工具调用待审批 · run_shell',
      severity: 'warning',
      actionView: 'chat',
      actionId: 'conv-1',
      agentId: 'agent-1',
    }))
  })
})
