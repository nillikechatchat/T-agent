import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
const agentAccess = vi.hoisted(() => ({
  requireAgentAccess: vi.fn(),
  requireAgentWriteAccess: vi.fn(),
}))
const actionsLib = vi.hoisted(() => ({
  buildPersonalActions: vi.fn(),
  executePersonalAction: vi.fn(),
}))
const actionStatesLib = vi.hoisted(() => ({
  snoozePersonalAction: vi.fn(),
}))
const dbMock = vi.hoisted(() => ({
  agentFindUnique: vi.fn(),
  auditLogCreate: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => sessionGuard)
vi.mock('@/lib/agent-access', () => agentAccess)
vi.mock('@/lib/personal-actions', () => actionsLib)
vi.mock('@/lib/personal-action-states', () => ({
  ...actionStatesLib,
  DEFAULT_SNOOZE_HOURS: 24,
  MAX_SNOOZE_HOURS: 168,
}))
vi.mock('@/lib/db', () => ({
  db: {
    agent: { findUnique: dbMock.agentFindUnique },
    auditLog: { create: dbMock.auditLogCreate },
  },
}))

import { GET } from '@/app/api/agents/[id]/personal/actions/route'
import { POST as executeAction } from '@/app/api/agents/[id]/personal/actions/execute/route'
import { POST as snoozeAction } from '@/app/api/agents/[id]/personal/actions/snooze/route'

function request(path = '/api/agents/agent-1/personal/actions', body?: unknown) {
  return new NextRequest(`http://localhost${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}

function params() {
  return { params: Promise.resolve({ id: 'agent-1' }) }
}

describe('personal next actions route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionGuard.requireSession.mockResolvedValue({ ok: true, userId: 'user-1' })
    agentAccess.requireAgentAccess.mockResolvedValue(true)
    agentAccess.requireAgentWriteAccess.mockResolvedValue(true)
    dbMock.agentFindUnique.mockResolvedValue({ createdBy: 'user-1' })
    dbMock.auditLogCreate.mockResolvedValue({})
    actionStatesLib.snoozePersonalAction.mockResolvedValue({
      key: 'daily_plan:2026-12-30',
      snoozedUntil: '2026-12-31T09:00:00.000Z',
    })
    actionsLib.executePersonalAction.mockResolvedValue({
      ok: true,
      actionId: 'daily-plan:2026-12-30',
      kind: 'daily_plan',
      result: { delivered: true },
    })
    actionsLib.buildPersonalActions.mockResolvedValue({
      agentId: 'agent-1',
      generatedAt: '2026-12-30T09:00:00.000Z',
      snoozed: 0,
      actions: [{
        id: 'daily-plan:2026-12-30',
        key: 'daily_plan:2026-12-30',
        kind: 'daily_plan',
        title: '投递今日计划',
        detail: '今天还没有每日计划',
        priority: 'high',
        method: 'POST',
        endpoint: '/api/agents/agent-1/personal/daily-plan',
        body: {},
        target: {},
      }],
    })
  })

  it('rejects anonymous requests', async () => {
    sessionGuard.requireSession.mockResolvedValue({
      ok: false,
      response: new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 }),
    })
    const response = await GET(request(), params())
    expect(response.status).toBe(401)
    expect(actionsLib.buildPersonalActions).not.toHaveBeenCalled()
  })

  it('returns 404 without agent read access', async () => {
    agentAccess.requireAgentAccess.mockResolvedValue(false)
    const response = await GET(request(), params())
    expect(response.status).toBe(404)
    expect(actionsLib.buildPersonalActions).not.toHaveBeenCalled()
  })

  it('returns derived actions for the agent', async () => {
    const response = await GET(request(), params())
    expect(response.status).toBe(200)
    expect(actionsLib.buildPersonalActions).toHaveBeenCalledWith('agent-1')
    await expect(response.json()).resolves.toEqual(expect.objectContaining({
      agentId: 'agent-1',
      actions: [expect.objectContaining({ kind: 'daily_plan', method: 'POST' })],
    }))
  })

  it('executes a derived action and writes an audit log', async () => {
    const response = await executeAction(
      request('/api/agents/agent-1/personal/actions/execute', { actionId: 'daily-plan:2026-12-30' }),
      params()
    )
    expect(response.status).toBe(200)
    expect(actionsLib.executePersonalAction).toHaveBeenCalledWith('agent-1', 'daily-plan:2026-12-30')
    expect(dbMock.auditLogCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        agentId: 'agent-1',
        userId: 'user-1',
        action: 'personal.action.execute',
        resource: 'daily_plan:daily-plan:2026-12-30',
      }),
    })
    await expect(response.json()).resolves.toEqual(expect.objectContaining({ ok: true }))
  })

  it('requires actionId and write access to execute', async () => {
    const missing = await executeAction(
      request('/api/agents/agent-1/personal/actions/execute', {}),
      params()
    )
    expect(missing.status).toBe(400)

    agentAccess.requireAgentWriteAccess.mockResolvedValue(false)
    const denied = await executeAction(
      request('/api/agents/agent-1/personal/actions/execute', { actionId: 'daily-plan:2026-12-30' }),
      params()
    )
    expect(denied.status).toBe(403)
    expect(actionsLib.executePersonalAction).not.toHaveBeenCalled()
  })

  it('maps unavailable and failed executions to 409 and 422', async () => {
    actionsLib.executePersonalAction.mockResolvedValue({
      ok: false,
      reason: 'not_available',
      message: '该建议已失效或处于延后状态',
    })
    const unavailable = await executeAction(
      request('/api/agents/agent-1/personal/actions/execute', { actionId: 'stale' }),
      params()
    )
    expect(unavailable.status).toBe(409)

    actionsLib.executePersonalAction.mockResolvedValue({
      ok: false,
      reason: 'failed',
      message: '没有可重试的失败步骤',
    })
    const failed = await executeAction(
      request('/api/agents/agent-1/personal/actions/execute', { actionId: 'goal-retry:1:2' }),
      params()
    )
    expect(failed.status).toBe(422)
    expect(dbMock.auditLogCreate).not.toHaveBeenCalled()
  })

  it('snoozes an action for the resolved owner and clamps hours', async () => {
    const response = await snoozeAction(
      request('/api/agents/agent-1/personal/actions/snooze', {
        key: 'daily_plan:2026-12-30',
        hours: 999,
      }),
      params()
    )
    expect(response.status).toBe(200)
    expect(actionStatesLib.snoozePersonalAction).toHaveBeenCalledWith(
      'user-1',
      'agent-1',
      'daily_plan:2026-12-30',
      168
    )
  })

  it('validates snooze keys and rejects agents without an owner', async () => {
    const missingKey = await snoozeAction(
      request('/api/agents/agent-1/personal/actions/snooze', {}),
      params()
    )
    expect(missingKey.status).toBe(400)

    dbMock.agentFindUnique.mockResolvedValue(null)
    const noOwner = await snoozeAction(
      request('/api/agents/agent-1/personal/actions/snooze', { key: 'daily_plan:2026-12-30' }),
      params()
    )
    expect(noOwner.status).toBe(404)
    expect(actionStatesLib.snoozePersonalAction).not.toHaveBeenCalled()
  })
})
