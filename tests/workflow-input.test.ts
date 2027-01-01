import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { validateWorkflowInput } from '@/lib/workflow-input'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
vi.mock('@/lib/session-guard', () => sessionGuard)
vi.mock('@/lib/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/db')>()
  return {
    ...actual,
    db: {
      ...actual.db,
      workflow: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
      agent: { count: vi.fn() },
    },
  }
})

import { POST as createWorkflow } from '@/app/api/workflows/route'
import { PATCH as patchWorkflow } from '@/app/api/workflows/[id]/route'

const adminSession = { ok: true, userId: 'admin-1', role: 'admin' }

function request(path: string, body: unknown, method = 'POST') {
  return new NextRequest(`http://localhost${path}`, {
    method,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

describe('workflow input validation', () => {
  it('accepts a valid graph', () => {
    const result = validateWorkflowInput({
      name: 'Flow',
      nodes: [{ id: 'n1', agentId: 'a1', agentName: 'Atlas', agentType: 'assistant', x: 10, y: 20 }],
      edges: [],
    })
    expect(result.ok).toBe(true)
  })

  it.each([
    [{ name: 'Flow', nodes: 'bad' }, 'nodes 必须是数组'],
    [{ name: 'Flow', nodes: [{ id: 'n1', agentId: 'a1', agentName: 'A', agentType: 'assistant' }], edges: [{ fromNodeId: 'n1', toNodeId: 'missing' }] }, '边引用了不存在的节点'],
    [{ name: 'Flow', nodes: [{ id: 'n1', agentId: 'a1', agentName: 'A', agentType: 'assistant', config: 'not json' }] }, '节点 config 不是合法 JSON'],
    [{ name: 'Flow', nodes: [{ id: 'n1', agentId: 'a1', agentName: 'A', agentType: 'assistant' }, { id: 'n1', agentId: 'a2', agentName: 'B', agentType: 'assistant' }] }, '节点 id 重复'],
    [{ name: 'Flow', nodes: [{ id: 'n1', agentId: 'a1', agentName: 'A', agentType: 'assistant', x: Number.POSITIVE_INFINITY }] }, '节点 x 必须是有效坐标'],
    [{ name: 'Flow', createdBy: 'other' }, '不支持的字段: createdBy'],
  ])('rejects invalid workflow %#', (payload, expected) => {
    const result = validateWorkflowInput(payload)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toBe(expected)
  })
})

describe('workflow routes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionGuard.requireSession.mockResolvedValue(adminSession)
  })

  it('returns 400 for non-array nodes instead of crashing', async () => {
    const res = await createWorkflow(request('/api/workflows', { name: 'Flow', nodes: {} }))
    expect(res.status).toBe(400)
    expect(db.workflow.create).not.toHaveBeenCalled()
  })

  it('returns 400 for malformed JSON on PATCH', async () => {
    vi.mocked(db.workflow.findUnique).mockResolvedValue({ id: 'w1', createdBy: 'admin-1' } as never)
    const res = await patchWorkflow(request('/api/workflows/w1', '{bad', 'PATCH'), {
      params: Promise.resolve({ id: 'w1' }),
    })
    expect(res.status).toBe(400)
    expect(db.workflow.update).not.toHaveBeenCalled()
  })
})
