import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))

vi.mock('@/lib/session-guard', () => sessionGuard)

import { GET, POST } from '@/app/api/analytics/token-optimization/route'

type DbMock = {
  agent: { findUnique: ReturnType<typeof vi.fn> }
  tokenOptimizationRun: { findMany: ReturnType<typeof vi.fn> }
  tokenOptimizationPolicy: {
    findFirst: ReturnType<typeof vi.fn>
    findMany: ReturnType<typeof vi.fn>
    create: ReturnType<typeof vi.fn>
    update: ReturnType<typeof vi.fn>
  }
}

const mockedDb = db as unknown as DbMock
const validPolicy = {
  scope: 'chat',
  inputBudget: 8000,
  outputBudget: 2048,
  historyBudget: 2000,
  retrievalBudget: 2400,
  skillBudget: 1200,
  toolBudget: 1200,
  fallbackInputBudget: 12000,
  fallbackOutputBudget: 4096,
}

describe('Token optimization analytics route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockedDb.tokenOptimizationRun.findMany.mockResolvedValue([])
    mockedDb.tokenOptimizationPolicy.findMany.mockResolvedValue([])
    mockedDb.tokenOptimizationPolicy.findFirst.mockResolvedValue(null)
  })

  it('should aggregate only agents visible to a regular user', async () => {
    sessionGuard.requireSession.mockResolvedValue({ ok: true, userId: 'user-1', username: 'member', role: 'user' })
    mockedDb.tokenOptimizationRun.findMany.mockResolvedValue([
      { agentId: 'agent-1', scope: 'chat', inputEstimated: 100, inputActual: 80, outputActual: 20, savedTokens: 40, fallbackUsed: true, qualityStatus: 'PASS' },
      { agentId: 'agent-1', scope: 'chat', inputEstimated: 100, inputActual: null, outputActual: 10, savedTokens: 20, fallbackUsed: false, qualityStatus: 'FAIL' },
    ])

    const response = await GET(new NextRequest('http://localhost/api/analytics/token-optimization'))
    const payload = await response.json()

    expect(mockedDb.tokenOptimizationRun.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { agent: { createdBy: 'user-1' } },
    }))
    expect(mockedDb.tokenOptimizationPolicy.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { agent: { createdBy: 'user-1' } },
    }))
    expect(payload.aggregate).toMatchObject({ requestCount: 2, inputTokens: 180, outputTokens: 30, savedTokens: 60, savingsRate: 25, fallbackRate: 50 })
    expect(payload.aggregate.quality).toMatchObject({ pass: 1, fail: 1, pending: 0, passRate: 50 })
  })

  it('should reject regular user access to another agent', async () => {
    sessionGuard.requireSession.mockResolvedValue({ ok: true, userId: 'user-1', username: 'member', role: 'user' })
    mockedDb.agent.findUnique.mockResolvedValue({ createdBy: 'user-2' })

    const response = await GET(new NextRequest('http://localhost/api/analytics/token-optimization?agentId=agent-2'))

    expect(response.status).toBe(404)
    expect(mockedDb.tokenOptimizationRun.findMany).not.toHaveBeenCalled()
  })

  it('should create a validated policy for an administrator', async () => {
    sessionGuard.requireSession.mockResolvedValue({ ok: true, userId: 'admin-1', username: 'admin', role: 'admin' })
    mockedDb.tokenOptimizationPolicy.create.mockResolvedValue({ id: 'policy-1', version: 1, ...validPolicy, createdBy: 'admin-1' })

    const response = await POST(new NextRequest('http://localhost/api/analytics/token-optimization', {
      method: 'POST',
      body: JSON.stringify(validPolicy),
    }))

    expect(response.status).toBe(201)
    expect(mockedDb.tokenOptimizationPolicy.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ version: 1, createdBy: 'admin-1', scope: 'chat' }),
    }))
  })

  it('should increment the version when an administrator updates a policy', async () => {
    sessionGuard.requireSession.mockResolvedValue({ ok: true, userId: 'admin-1', username: 'admin', role: 'admin' })
    mockedDb.tokenOptimizationPolicy.findFirst.mockResolvedValue({ id: 'policy-1', version: 3 })
    mockedDb.tokenOptimizationPolicy.update.mockResolvedValue({ id: 'policy-1', version: 4, ...validPolicy })

    const response = await POST(new NextRequest('http://localhost/api/analytics/token-optimization', {
      method: 'POST',
      body: JSON.stringify({ ...validPolicy, id: 'policy-1', enabled: false }),
    }))

    expect(response.status).toBe(200)
    expect(mockedDb.tokenOptimizationPolicy.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'policy-1' },
      data: expect.objectContaining({ version: 4, enabled: false }),
    }))
  })

  it('should reject invalid policy budgets', async () => {
    sessionGuard.requireSession.mockResolvedValue({ ok: true, userId: 'admin-1', username: 'admin', role: 'admin' })

    const response = await POST(new NextRequest('http://localhost/api/analytics/token-optimization', {
      method: 'POST',
      body: JSON.stringify({ ...validPolicy, fallbackInputBudget: 7999 }),
    }))

    expect(response.status).toBe(400)
    await expect(response.json()).resolves.toMatchObject({ error: '策略校验失败' })
  })
})
