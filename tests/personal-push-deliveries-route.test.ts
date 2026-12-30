import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
const agentAccess = vi.hoisted(() => ({
  requireAgentAccess: vi.fn(),
  requireAgentWriteAccess: vi.fn(),
}))
const pushLib = vi.hoisted(() => ({
  resolveAgentPushOwner: vi.fn(),
  listChannelPushDeliveries: vi.fn(),
  retryPersonalPushDelivery: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => sessionGuard)
vi.mock('@/lib/agent-access', () => agentAccess)
vi.mock('@/lib/personal-push', () => pushLib)

import { GET, POST } from '@/app/api/agents/[id]/personal/push-channels/[channelId]/deliveries/route'

function request(path: string, method = 'GET', body?: unknown) {
  return new NextRequest(`http://localhost${path}`, {
    method,
    ...(body !== undefined
      ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }
      : {}),
  })
}

function params() {
  return { params: Promise.resolve({ id: 'agent-1', channelId: 'push_1' }) }
}

describe('personal push deliveries route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionGuard.requireSession.mockResolvedValue({ ok: true, userId: 'user-1' })
    agentAccess.requireAgentAccess.mockResolvedValue(true)
    agentAccess.requireAgentWriteAccess.mockResolvedValue(true)
    pushLib.resolveAgentPushOwner.mockResolvedValue('user-1')
    pushLib.listChannelPushDeliveries.mockResolvedValue([])
    pushLib.retryPersonalPushDelivery.mockResolvedValue({ ok: true, delivered: true })
  })

  it('rejects anonymous requests and unauthorized writes', async () => {
    sessionGuard.requireSession.mockResolvedValueOnce({
      ok: false,
      response: new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 }),
    })
    const anonymous = await GET(request('/api/agents/agent-1/personal/push-channels/push_1/deliveries'), params())
    expect(anonymous.status).toBe(401)

    agentAccess.requireAgentWriteAccess.mockResolvedValueOnce(false)
    const forbidden = await POST(
      request('/api/agents/agent-1/personal/push-channels/push_1/deliveries', 'POST', { deliveryId: 'd-1' }),
      params()
    )
    expect(forbidden.status).toBe(403)
  })

  it('passes event and limit filters to the delivery history query', async () => {
    pushLib.listChannelPushDeliveries.mockResolvedValueOnce([
      { id: 'd-1', event: 'daily_plan', status: 'failed', retryable: true },
    ])
    const response = await GET(
      request('/api/agents/agent-1/personal/push-channels/push_1/deliveries?event=daily_plan&limit=5'),
      params()
    )
    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({
      deliveries: [{ id: 'd-1', event: 'daily_plan', status: 'failed', retryable: true }],
    })
    expect(pushLib.listChannelPushDeliveries).toHaveBeenCalledWith('user-1', 'push_1', {
      event: 'daily_plan',
      limit: 5,
    })
  })

  it('validates deliveryId and maps retry outcomes to status codes', async () => {
    const emptyBody = await POST(
      request('/api/agents/agent-1/personal/push-channels/push_1/deliveries', 'POST', {}),
      params()
    )
    expect(emptyBody.status).toBe(400)

    const ok = await POST(
      request('/api/agents/agent-1/personal/push-channels/push_1/deliveries', 'POST', { deliveryId: 'd-1' }),
      params()
    )
    expect(ok.status).toBe(200)
    await expect(ok.json()).resolves.toEqual({ delivered: true })
    expect(pushLib.retryPersonalPushDelivery).toHaveBeenCalledWith('user-1', 'push_1', 'd-1')

    for (const [reason, status] of [
      ['not_found', 404],
      ['already_delivered', 409],
      ['disabled', 409],
      ['expired', 409],
    ] as const) {
      pushLib.retryPersonalPushDelivery.mockResolvedValueOnce({ ok: false, reason })
      const response = await POST(
        request('/api/agents/agent-1/personal/push-channels/push_1/deliveries', 'POST', { deliveryId: 'd-1' }),
        params()
      )
      expect(response.status).toBe(status)
    }
  })
})
