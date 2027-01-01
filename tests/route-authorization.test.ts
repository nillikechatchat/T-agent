import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
const workspace = vi.hoisted(() => ({
  getWorkspaceInfo: vi.fn(),
  clearWorkspace: vi.fn(),
}))
const toolGuard = vi.hoisted(() => ({ getDefaultToolGuard: vi.fn() }))

vi.mock('@/lib/session-guard', () => sessionGuard)
vi.mock('@/lib/workspace', () => workspace)
vi.mock('@/lib/tool-guard', () => toolGuard)

import { GET as searchGet } from '@/app/api/search/route'
import { GET as workspaceGet, DELETE as workspaceDelete } from '@/app/api/workspace/route'
import { POST as mcpPost } from '@/app/api/mcp/servers/route'
import { POST as toolGuardPost } from '@/app/api/tool-guard/rules/route'
import { GET as groupChatGet, POST as groupChatPost } from '@/app/api/group-chat/route'
import { GET as providersGet } from '@/app/api/providers/custom/route'
import { PATCH as memoryPatch, DELETE as memoryDelete } from '@/app/api/agents/[id]/memories/route'

const userSession = { ok: true, userId: 'user-1', role: 'user' }
const adminSession = { ok: true, userId: 'admin-1', role: 'admin' }

function request(path: string, init?: ConstructorParameters<typeof NextRequest>[1]) {
  return new NextRequest(`http://localhost${path}`, init)
}

describe('route authorization and isolation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionGuard.requireSession.mockResolvedValue(userSession)
    workspace.getWorkspaceInfo.mockResolvedValue({ files: [] })
    workspace.clearWorkspace.mockResolvedValue(undefined)
    vi.mocked(db.agent.findMany).mockResolvedValue([])
    vi.mocked(db.task.findMany).mockResolvedValue([])
    vi.mocked(db.conversation.findMany).mockResolvedValue([])
    vi.mocked(db.paper.findMany).mockResolvedValue([])
    vi.mocked(db.newsArticle.findMany).mockResolvedValue([])
    vi.mocked(db.groupConversation.findMany).mockResolvedValue([])
    vi.mocked(db.customProvider.findMany).mockResolvedValue([])
  })

  it('requires authentication for global search', async () => {
    sessionGuard.requireSession.mockResolvedValue({
      ok: false,
      response: new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 }),
    })

    const response = await searchGet(request('/api/search?q=test'))

    expect(response.status).toBe(401)
    expect(db.agent.findMany).not.toHaveBeenCalled()
  })

  it('scopes search conversations to their creator without restricting public papers', async () => {
    const response = await searchGet(request('/api/search?q=agent'))

    expect(response.status).toBe(200)
    expect(db.conversation.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        AND: expect.arrayContaining([
          { OR: [{ createdBy: 'user-1' }, { createdBy: '' }] },
        ]),
      }),
    }))
    expect(db.paper.findMany).toHaveBeenCalledWith(expect.not.objectContaining({
      where: expect.objectContaining({ createdBy: expect.anything() }),
    }))
    expect(db.newsArticle.findMany).toHaveBeenCalled()
  })

  it('searches conversation message contents and returns the latest message preview', async () => {
    const response = await searchGet(request('/api/search?q=部署报告'))

    expect(response.status).toBe(200)
    expect(db.conversation.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        AND: expect.arrayContaining([
          { OR: [{ createdBy: 'user-1' }, { createdBy: '' }] },
          {
            OR: expect.arrayContaining([
              { title: { contains: '部署报告' } },
              { agent: { name: { contains: '部署报告' } } },
              { messages: { some: { content: { contains: '部署报告' } } } },
            ]),
          },
        ]),
      }),
      include: expect.objectContaining({
        messages: expect.objectContaining({ take: 1 }),
      }),
    }))
  })

  it('lists only accessible workspaces and rejects deleting another owner workspace', async () => {
    vi.mocked(db.agent.findMany).mockResolvedValue([{ id: 'system-agent' } as never])
    const list = await workspaceGet(request('/api/workspace'))
    expect(list.status).toBe(200)
    expect(db.agent.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { OR: [{ createdBy: 'user-1' }, { createdBy: '' }] },
    }))

    vi.mocked(db.agent.findUnique).mockResolvedValue({ id: 'agent-2', createdBy: 'user-2' } as never)
    const forbidden = await workspaceDelete(request('/api/workspace?agentId=agent-2', { method: 'DELETE' }))
    expect(forbidden.status).toBe(403)
    expect(workspace.clearWorkspace).not.toHaveBeenCalled()
  })

  it.each([
    ['MCP server', mcpPost, '/api/mcp/servers', { name: 'shared' }],
    ['ToolGuard rule', toolGuardPost, '/api/tool-guard/rules', {
      name: 'block', toolName: 'shell', pattern: 'rm', action: 'deny',
    }],
  ])('prevents regular users from creating a %s', async (_name, handler, path, body) => {
    const response = await handler(request(path, { method: 'POST', body: JSON.stringify(body) }))

    expect(response.status).toBe(403)
    expect(db.mcpServer.create).not.toHaveBeenCalled()
    expect(toolGuard.getDefaultToolGuard).not.toHaveBeenCalled()
  })

  it('allows administrators to manage MCP servers and tool rules', async () => {
    sessionGuard.requireSession.mockResolvedValue(adminSession)
    vi.mocked(db.mcpServer.create).mockResolvedValue({ id: 'mcp-1', name: 'shared' } as never)
    const guard = { getRules: vi.fn().mockReturnValue([]), addRule: vi.fn() }
    toolGuard.getDefaultToolGuard.mockResolvedValue(guard)

    const mcpResponse = await mcpPost(request('/api/mcp/servers', {
      method: 'POST', body: JSON.stringify({ name: 'shared', transport: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem'] }),
    }))
    const ruleResponse = await toolGuardPost(request('/api/tool-guard/rules', {
      method: 'POST',
      body: JSON.stringify({ name: 'block', toolName: 'shell', pattern: 'rm', action: 'deny' }),
    }))

    expect(mcpResponse.status).toBe(201)
    expect(ruleResponse.status).toBe(201)
    expect(guard.addRule).toHaveBeenCalledOnce()
  })

  it('scopes group chat lists and rejects members the user cannot access', async () => {
    await groupChatGet(request('/api/group-chat'))
    expect(db.groupConversation.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { createdBy: 'user-1' },
    }))

    vi.mocked(db.agent.findMany).mockResolvedValue([
      { id: 'agent-1', name: 'One', createdBy: 'user-1' },
      { id: 'agent-2', name: 'Two', createdBy: 'user-2' },
    ] as never)
    const response = await groupChatPost(request('/api/group-chat', {
      method: 'POST',
      body: JSON.stringify({ agentIds: ['agent-1', 'agent-2'] }),
    }))
    expect(response.status).toBe(403)
    expect(db.groupConversation.create).not.toHaveBeenCalled()
  })

  it('shows only owned and shared custom providers to regular users', async () => {
    await providersGet(request('/api/providers/custom'))

    expect(db.customProvider.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { OR: [{ createdBy: 'user-1' }, { createdBy: '' }] },
    }))
  })

  it('does not update or delete a memory through another agent id', async () => {
    vi.mocked(db.agent.findUnique).mockResolvedValue({ id: 'agent-1', createdBy: 'user-1' } as never)
    vi.mocked(db.memory.updateMany).mockResolvedValue({ count: 0 })
    vi.mocked(db.memory.deleteMany).mockResolvedValue({ count: 0 })

    const params = Promise.resolve({ id: 'agent-1' })
    const patchResponse = await memoryPatch(request('/api/agents/agent-1/memories?memoryId=memory-2', {
      method: 'PATCH',
      body: JSON.stringify({ content: 'changed' }),
    }), { params })
    const deleteResponse = await memoryDelete(request('/api/agents/agent-1/memories?memoryId=memory-2', {
      method: 'DELETE',
    }), { params })

    expect(patchResponse.status).toBe(404)
    expect(deleteResponse.status).toBe(404)
    expect(db.memory.updateMany).toHaveBeenCalledWith({
      where: { id: 'memory-2', agentId: 'agent-1' },
      data: expect.objectContaining({ content: 'changed' }),
    })
    expect(db.memory.deleteMany).toHaveBeenCalledWith({
      where: { id: 'memory-2', agentId: 'agent-1' },
    })
  })
})
