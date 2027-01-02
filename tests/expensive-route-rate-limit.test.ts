import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
const mcpClient = vi.hoisted(() => ({ callTool: vi.fn() }))
const scheduler = vi.hoisted(() => ({ executeScheduledTask: vi.fn() }))
const llm = vi.hoisted(() => ({ chatCompletion: vi.fn(), resolveModel: vi.fn() }))

vi.mock('@/lib/session-guard', () => sessionGuard)
vi.mock('@/lib/mcp-client', () => ({ mcpClientManager: mcpClient }))
vi.mock('@/lib/scheduler', () => scheduler)
vi.mock('@/lib/llm', () => llm)
vi.mock('@/lib/db', () => ({
  db: {
    agent: { findMany: vi.fn().mockResolvedValue([]) },
    workflow: { findUnique: vi.fn() },
    task: { findUnique: vi.fn() },
  },
}))

import { POST as mcpCall } from '@/app/api/mcp/call/route'
import { POST as workflowRun } from '@/app/api/workflows/run/route'
import { POST as taskRun } from '@/app/api/tasks/[id]/run/route'

function request(path: string, body: unknown) {
  return new NextRequest(`http://localhost${path}`, {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('高代价接口限流', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionGuard.requireSession.mockResolvedValue({
      ok: true, userId: `user-${Math.random()}`, username: 'u', role: 'user',
    })
    mcpClient.callTool.mockResolvedValue({ content: [] })
    scheduler.executeScheduledTask.mockResolvedValue({ success: true, reply: 'ok' })
  })

  it('MCP 工具调用超过每分钟 20 次被限流', async () => {
    const userId = 'mcp-burst-user'
    // 直调 MCP 仅限管理员，因此限流测试使用管理员身份验证阈值本身。
    sessionGuard.requireSession.mockResolvedValue({ ok: true, userId, username: 'u', role: 'admin' })
    const body = { serverId: 's1', toolName: 'echo', args: {} }

    for (let i = 0; i < 20; i++) {
      const res = await mcpCall(request('/api/mcp/call', body))
      expect(res.status).not.toBe(429)
    }
    const limited = await mcpCall(request('/api/mcp/call', body))

    expect(limited.status).toBe(429)
    expect(limited.headers.get('Retry-After')).toBeTruthy()
    expect(mcpClient.callTool).toHaveBeenCalledTimes(20)
  })

  it('工作流执行超过每分钟 10 次被限流，且不会真正调用模型', async () => {
    const userId = 'workflow-burst-user'
    sessionGuard.requireSession.mockResolvedValue({ ok: true, userId, username: 'u', role: 'user' })
    const body = { nodes: [{ id: 'n1', agentId: 'a1', agentName: 'A', agentType: 'assistant', config: { temperature: 0.7, maxTokens: 100 } }], edges: [], input: 'hi' }

    let limitedStatus = 0
    for (let i = 0; i < 11; i++) {
      const res = await workflowRun(request('/api/workflows/run', body))
      if (res.status === 429) {
        limitedStatus = res.status
        break
      }
    }

    expect(limitedStatus).toBe(429)
    expect(llm.chatCompletion).not.toHaveBeenCalled()
  })

  it('任务手动触发超过每分钟 10 次被限流', async () => {
    const userId = 'task-burst-user'
    sessionGuard.requireSession.mockResolvedValue({ ok: true, userId, username: 'u', role: 'user' })

    let limitedStatus = 0
    for (let i = 0; i < 11; i++) {
      const res = await taskRun(request('/api/tasks/t1/run', {}), { params: Promise.resolve({ id: 't1' }) })
      if (res.status === 429) {
        limitedStatus = res.status
        break
      }
    }

    expect(limitedStatus).toBe(429)
  })

  it('限流按用户隔离，互不影响', async () => {
    const body = { serverId: 's1', toolName: 'echo', args: {} }
    sessionGuard.requireSession.mockResolvedValue({ ok: true, userId: 'user-a', username: 'a', role: 'user' })
    for (let i = 0; i < 21; i++) await mcpCall(request('/api/mcp/call', body))

    sessionGuard.requireSession.mockResolvedValue({ ok: true, userId: 'user-b', username: 'b', role: 'user' })
    const other = await mcpCall(request('/api/mcp/call', body))

    expect(other.status).not.toBe(429)
  })
})
