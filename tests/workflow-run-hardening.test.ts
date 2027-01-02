import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  rateLimit: vi.fn(),
  enforceUsageQuota: vi.fn(),
  chatCompletion: vi.fn(),
  resolveModel: vi.fn(),
  findManyAgents: vi.fn(),
  findUniqueWorkflow: vi.fn(),
  createWorkflowRun: vi.fn(),
  deleteManyRuns: vi.fn(),
  loggerError: vi.fn(),
  loggerWarn: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/rate-limit', () => ({ rateLimit: mocks.rateLimit }))
vi.mock('@/lib/quota-response', () => ({ enforceUsageQuota: mocks.enforceUsageQuota }))
vi.mock('@/lib/llm', () => ({
  chatCompletion: mocks.chatCompletion,
  resolveModel: mocks.resolveModel,
}))
vi.mock('@/lib/db', () => ({
  db: {
    agent: { findMany: mocks.findManyAgents },
    workflow: { findUnique: mocks.findUniqueWorkflow },
    workflowRun: { create: mocks.createWorkflowRun, deleteMany: mocks.deleteManyRuns },
  },
}))
vi.mock('@/lib/logger', () => ({
  logger: { error: mocks.loggerError, warn: mocks.loggerWarn },
}))

import { POST as runWorkflow } from '@/app/api/workflows/run/route'
import { DELETE as deleteRuns } from '@/app/api/workflows/runs/route'

const jsonRequest = (url: string, body: unknown) =>
  new NextRequest(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })

describe('workflow run hardening', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    mocks.rateLimit.mockResolvedValue(null)
    mocks.enforceUsageQuota.mockResolvedValue({ ok: true })
    mocks.resolveModel.mockResolvedValue('model-1')
    mocks.findManyAgents.mockResolvedValue([])
    mocks.createWorkflowRun.mockResolvedValue({})
  })

  it('rejects oversized workflow graphs before calling the model', async () => {
    const nodes = Array.from({ length: 31 }, (_, idx) => ({ id: `n${idx}`, agentId: `a${idx}` }))
    const res = await runWorkflow(jsonRequest('http://localhost/api/workflows/run', { nodes, edges: [] }))
    expect(res.status).toBe(400)
    expect(mocks.findManyAgents).not.toHaveBeenCalled()
  })

  it('sanitizes node model errors in both response and persisted history', async () => {
    mocks.findManyAgents.mockResolvedValue([{ id: 'a1', name: 'Analyst', type: 'assistant' }])
    mocks.chatCompletion.mockRejectedValue(new Error('API_KEY_SECRET leaked'))
    const res = await runWorkflow(jsonRequest('http://localhost/api/workflows/run', {
      nodes: [{ id: 'n1', agentId: 'a1', agentName: 'Analyst', agentType: 'assistant' }],
      edges: [],
    }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(false)
    expect(JSON.stringify(body)).not.toContain('API_KEY_SECRET')
    expect(mocks.loggerWarn).toHaveBeenCalled()
    const persisted = mocks.createWorkflowRun.mock.calls[0][0].data.steps
    expect(persisted).not.toContain('API_KEY_SECRET')
  })

  it('rejects malformed workflow run deletion payloads', async () => {
    mocks.requireSession.mockResolvedValueOnce({ ok: true, userId: 'admin-1', role: 'admin' })
    const res = await deleteRuns(jsonRequest('http://localhost/api/workflows/runs', { ids: Array(101).fill('id') }))
    expect(res.status).toBe(400)
    expect(mocks.deleteManyRuns).not.toHaveBeenCalled()
  })

  it('rejects executing a workflow owned by another user', async () => {
    mocks.findUniqueWorkflow.mockResolvedValue({ createdBy: 'other-user' })
    const res = await runWorkflow(jsonRequest('http://localhost/api/workflows/run', {
      nodes: [{ id: 'n1', agentId: 'a1', agentName: 'Analyst', agentType: 'assistant' }],
      edges: [],
      workflowId: 'wf-1',
    }))
    expect(res.status).toBe(403)
    expect(mocks.findManyAgents).not.toHaveBeenCalled()
    expect(mocks.chatCompletion).not.toHaveBeenCalled()
  })

  it('rejects workflows referencing agents the user cannot access', async () => {
    mocks.findManyAgents.mockResolvedValue([])
    const res = await runWorkflow(jsonRequest('http://localhost/api/workflows/run', {
      nodes: [{ id: 'n1', agentId: 'a1', agentName: 'Analyst', agentType: 'assistant' }],
      edges: [],
    }))
    expect(res.status).toBe(404)
    expect(mocks.chatCompletion).not.toHaveBeenCalled()
  })
})
