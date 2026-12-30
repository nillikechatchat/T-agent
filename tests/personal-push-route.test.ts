import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
const agentAccess = vi.hoisted(() => ({
  requireAgentAccess: vi.fn(),
  requireAgentWriteAccess: vi.fn(),
}))
const pushLib = vi.hoisted(() => ({
  resolveAgentPushOwner: vi.fn(),
  listPersonalPushChannels: vi.fn(),
  createPersonalPushChannel: vi.fn(),
  updatePersonalPushChannel: vi.fn(),
  deletePersonalPushChannel: vi.fn(),
  sendPersonalPushTest: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => sessionGuard)
vi.mock('@/lib/agent-access', () => agentAccess)
vi.mock('@/lib/personal-push', () => pushLib)

import {
  GET as listChannels,
  POST as createChannel,
} from '@/app/api/agents/[id]/personal/push-channels/route'
import {
  DELETE as deleteChannel,
  PATCH as updateChannel,
} from '@/app/api/agents/[id]/personal/push-channels/[channelId]/route'
import { POST as testChannel } from '@/app/api/agents/[id]/personal/push-channels/[channelId]/test/route'

const CHANNEL = {
  id: 'push_1',
  name: '机器人',
  url: 'https://hooks.example.com/a',
  events: ['daily_plan'],
  enabled: true,
  createdAt: '2026-12-30T09:00:00.000Z',
  lastDeliveryAt: '',
  lastError: '',
}

function request(path: string, method = 'GET', body?: unknown) {
  return new NextRequest(`http://localhost${path}`, {
    method,
    ...(body !== undefined
      ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }
      : {}),
  })
}

function params(channelId = 'push_1') {
  return { params: Promise.resolve({ id: 'agent-1', channelId }) }
}

describe('personal push channel routes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionGuard.requireSession.mockResolvedValue({ ok: true, userId: 'user-1' })
    agentAccess.requireAgentAccess.mockResolvedValue(true)
    agentAccess.requireAgentWriteAccess.mockResolvedValue(true)
    pushLib.resolveAgentPushOwner.mockResolvedValue('user-1')
    pushLib.listPersonalPushChannels.mockResolvedValue([CHANNEL])
    pushLib.createPersonalPushChannel.mockResolvedValue({ channel: CHANNEL, secret: 'pwhsec_x' })
    pushLib.updatePersonalPushChannel.mockResolvedValue(CHANNEL)
    pushLib.deletePersonalPushChannel.mockResolvedValue(true)
    pushLib.sendPersonalPushTest.mockResolvedValue({ ok: true })
  })

  it('rejects anonymous and unauthorized requests', async () => {
    sessionGuard.requireSession.mockResolvedValueOnce({
      ok: false,
      response: new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 }),
    })
    expect((await listChannels(request('/api/agents/agent-1/personal/push-channels'), params())).status).toBe(401)

    agentAccess.requireAgentAccess.mockResolvedValueOnce(false)
    expect((await listChannels(request('/api/agents/agent-1/personal/push-channels'), params())).status).toBe(404)

    agentAccess.requireAgentWriteAccess.mockResolvedValueOnce(false)
    const create = await createChannel(
      request('/api/agents/agent-1/personal/push-channels', 'POST', { url: 'https://hooks.example.com/a' }),
      params()
    )
    expect(create.status).toBe(403)
  })

  it('lists channels for the agent owner and creates a new channel', async () => {
    const list = await listChannels(request('/api/agents/agent-1/personal/push-channels'), params())
    expect(list.status).toBe(200)
    await expect(list.json()).resolves.toEqual({ channels: [CHANNEL] })
    expect(pushLib.listPersonalPushChannels).toHaveBeenCalledWith('user-1')

    const created = await createChannel(
      request('/api/agents/agent-1/personal/push-channels', 'POST', {
        name: '机器人',
        url: 'https://hooks.example.com/a',
        events: ['daily_plan'],
      }),
      params()
    )
    expect(created.status).toBe(201)
    await expect(created.json()).resolves.toEqual({ channel: CHANNEL, secret: 'pwhsec_x' })
    expect(pushLib.createPersonalPushChannel).toHaveBeenCalledWith('user-1', {
      name: '机器人',
      url: 'https://hooks.example.com/a',
      events: ['daily_plan'],
    })
  })

  it('returns 400 when channel creation fails validation', async () => {
    pushLib.createPersonalPushChannel.mockRejectedValueOnce(new Error('推送地址不合法或指向内网地址'))
    const response = await createChannel(
      request('/api/agents/agent-1/personal/push-channels', 'POST', { url: 'http://127.0.0.1/hook' }),
      params()
    )
    expect(response.status).toBe(400)
    await expect(response.json()).resolves.toEqual({ error: '推送地址不合法或指向内网地址' })
  })

  it('updates, deletes and tests a channel', async () => {
    const updated = await updateChannel(
      request('/api/agents/agent-1/personal/push-channels/push_1', 'PATCH', { enabled: false }),
      params()
    )
    expect(updated.status).toBe(200)
    expect(pushLib.updatePersonalPushChannel).toHaveBeenCalledWith('user-1', 'push_1', {
      name: undefined,
      enabled: false,
      events: undefined,
    })

    pushLib.updatePersonalPushChannel.mockResolvedValueOnce(null)
    const missingUpdate = await updateChannel(
      request('/api/agents/agent-1/personal/push-channels/missing', 'PATCH', { enabled: true }),
      params('missing')
    )
    expect(missingUpdate.status).toBe(404)

    const deleted = await deleteChannel(
      request('/api/agents/agent-1/personal/push-channels/push_1', 'DELETE'),
      params()
    )
    expect(deleted.status).toBe(200)
    await expect(deleted.json()).resolves.toEqual({ ok: true })

    pushLib.deletePersonalPushChannel.mockResolvedValueOnce(false)
    const missingDelete = await deleteChannel(
      request('/api/agents/agent-1/personal/push-channels/missing', 'DELETE'),
      params('missing')
    )
    expect(missingDelete.status).toBe(404)

    const tested = await testChannel(
      request('/api/agents/agent-1/personal/push-channels/push_1/test', 'POST'),
      params()
    )
    expect(tested.status).toBe(200)
    await expect(tested.json()).resolves.toEqual({ ok: true })

    pushLib.sendPersonalPushTest.mockResolvedValueOnce({ ok: false, error: '接收端返回 500' })
    const failedTest = await testChannel(
      request('/api/agents/agent-1/personal/push-channels/push_1/test', 'POST'),
      params()
    )
    expect(failedTest.status).toBe(502)
    await expect(failedTest.json()).resolves.toEqual({ ok: false, error: '接收端返回 500' })
  })
})
