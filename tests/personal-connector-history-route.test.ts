import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
const agentAccess = vi.hoisted(() => ({ requireAgentAccess: vi.fn() }))
const historyLib = vi.hoisted(() => ({
  resolveAgentConnectorSyncHistory: vi.fn(),
  resolveAgentConnectorSyncHistoryArchive: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => sessionGuard)
vi.mock('@/lib/agent-access', () => agentAccess)
vi.mock('@/lib/personal-connector-history', () => historyLib)

import { GET } from '@/app/api/agents/[id]/personal/connectors/history/route'

function request(path: string) {
  return new NextRequest(`http://localhost${path}`)
}

function params() {
  return { params: Promise.resolve({ id: 'agent-1' }) }
}

describe('personal connector sync history route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionGuard.requireSession.mockResolvedValue({ ok: true, userId: 'user-1' })
    agentAccess.requireAgentAccess.mockResolvedValue(true)
    historyLib.resolveAgentConnectorSyncHistory.mockResolvedValue([])
    historyLib.resolveAgentConnectorSyncHistoryArchive.mockResolvedValue([])
  })

  it('rejects anonymous requests', async () => {
    sessionGuard.requireSession.mockResolvedValue({
      ok: false,
      response: new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 }),
    })
    const response = await GET(
      request('/api/agents/agent-1/personal/connectors/history'),
      params()
    )
    expect(response.status).toBe(401)
    expect(historyLib.resolveAgentConnectorSyncHistory).not.toHaveBeenCalled()
  })

  it('returns 404 without agent read access', async () => {
    agentAccess.requireAgentAccess.mockResolvedValue(false)
    const response = await GET(
      request('/api/agents/agent-1/personal/connectors/history'),
      params()
    )
    expect(response.status).toBe(404)
    expect(historyLib.resolveAgentConnectorSyncHistory).not.toHaveBeenCalled()
  })

  it('uses the default limit and forwards connector filters', async () => {
    historyLib.resolveAgentConnectorSyncHistory.mockResolvedValue([
      {
        agentId: 'agent-1',
        connectorId: 'conn-1',
        connectorName: '工作邮箱',
        connectorType: 'email',
        status: 'ok',
        imported: 3,
        error: '',
        at: '2026-12-30T09:00:00.000Z',
      },
    ])
    const response = await GET(
      request('/api/agents/agent-1/personal/connectors/history?connectorId=conn-1'),
      params()
    )
    expect(response.status).toBe(200)
    expect(historyLib.resolveAgentConnectorSyncHistory).toHaveBeenCalledWith('agent-1', {
      limit: 20,
      connectorId: 'conn-1',
    })
    await expect(response.json()).resolves.toEqual({
      entries: [expect.objectContaining({ connectorId: 'conn-1', imported: 3 })],
    })
  })

  it('clamps the requested limit between 1 and 100', async () => {
    await GET(
      request('/api/agents/agent-1/personal/connectors/history?limit=500'),
      params()
    )
    expect(historyLib.resolveAgentConnectorSyncHistory).toHaveBeenLastCalledWith('agent-1', {
      limit: 100,
      connectorId: undefined,
    })

    await GET(
      request('/api/agents/agent-1/personal/connectors/history?limit=0'),
      params()
    )
    expect(historyLib.resolveAgentConnectorSyncHistory).toHaveBeenLastCalledWith('agent-1', {
      limit: 1,
      connectorId: undefined,
    })

    await GET(
      request('/api/agents/agent-1/personal/connectors/history?limit=abc'),
      params()
    )
    expect(historyLib.resolveAgentConnectorSyncHistory).toHaveBeenLastCalledWith('agent-1', {
      limit: 20,
      connectorId: undefined,
    })
  })

  it('serves archived history when archived is requested', async () => {
    historyLib.resolveAgentConnectorSyncHistoryArchive.mockResolvedValue([
      {
        agentId: 'agent-1',
        connectorId: 'conn-1',
        connectorName: '工作邮箱',
        connectorType: 'email',
        status: 'ok',
        imported: 2,
        error: '',
        at: '2026-11-01T09:00:00.000Z',
      },
    ])
    const response = await GET(
      request('/api/agents/agent-1/personal/connectors/history?archived=1&limit=5&connectorId=conn-1'),
      params()
    )
    expect(response.status).toBe(200)
    expect(historyLib.resolveAgentConnectorSyncHistoryArchive).toHaveBeenCalledWith('agent-1', {
      limit: 5,
      connectorId: 'conn-1',
    })
    expect(historyLib.resolveAgentConnectorSyncHistory).not.toHaveBeenCalled()
    await expect(response.json()).resolves.toEqual({
      entries: [expect.objectContaining({ imported: 2 })],
    })
  })
})
