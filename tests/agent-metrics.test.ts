import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
vi.mock('@/lib/session-guard', () => sessionGuard)

import { GET as agentsGet } from '@/app/api/agents/route'

function request(path: string) {
  return new NextRequest(`http://localhost${path}`)
}

describe('智能体成功率来自真实运行记录', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionGuard.requireSession.mockResolvedValue({ ok: true, userId: 'admin-1', role: 'admin' })
    vi.mocked(db.agent.count).mockResolvedValue(1)
    vi.mocked(db.agent.findMany).mockResolvedValue([
      { id: 'agent-1', name: 'One', successRate: 95.0, totalRuns: 7 },
      { id: 'agent-2', name: 'Two', successRate: 95.0, totalRuns: 0 },
    ] as never)
  })

  it('按 AgentRun 明细计算成功率，而非写死的 95.0', async () => {
    vi.mocked(db.agentRun.groupBy).mockResolvedValue([
      { agentId: 'agent-1', status: 'success', _count: { _all: 3 } },
      { agentId: 'agent-1', status: 'failed', _count: { _all: 1 } },
    ] as never)

    const res = await agentsGet(request('/api/agents'))
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.agents[0].successRate).toBe(75)
    expect(body.agents[0].totalRuns).toBe(4)
  })

  it('无运行记录时返回 null，而不是虚构的 95%', async () => {
    vi.mocked(db.agentRun.groupBy).mockResolvedValue([] as never)

    const res = await agentsGet(request('/api/agents'))
    const body = await res.json()

    expect(body.agents[0].successRate).toBeNull()
    expect(body.agents[0].totalRuns).toBe(0)
    expect(body.agents[1].successRate).toBeNull()
  })

  it('查询按 agentId 隔离，只统计当前可见智能体的运行记录', async () => {
    vi.mocked(db.agentRun.groupBy).mockResolvedValue([] as never)

    await agentsGet(request('/api/agents'))

    expect(db.agentRun.groupBy).toHaveBeenCalledWith(expect.objectContaining({
      where: { agentId: { in: ['agent-1', 'agent-2'] } },
    }))
  })

  it('没有可见智能体时不查询运行记录', async () => {
    vi.mocked(db.agent.findMany).mockResolvedValue([] as never)

    const res = await agentsGet(request('/api/agents'))

    expect(res.status).toBe(200)
    expect(db.agentRun.groupBy).not.toHaveBeenCalled()
  })
})
