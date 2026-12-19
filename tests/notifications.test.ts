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
})
