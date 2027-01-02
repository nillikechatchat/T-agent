import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  listAllTools: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/mcp-client', () => ({ mcpClientManager: { listAllTools: mocks.listAllTools } }))
vi.mock('@/lib/mcp-catalog', () => ({
  getAllMcpServers: vi.fn(() => []),
  getMcpServersByCategory: vi.fn(() => []),
  searchMcpServers: vi.fn(() => []),
  getActiveMcpServers: vi.fn(() => []),
  MCP_STATS: {},
  MCP_CATEGORY_LABELS: {},
}))
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn() } }))

import { GET as getTools } from '@/app/api/mcp/tools/route'
import { GET as getCatalog } from '@/app/api/mcp/catalog/route'

describe('MCP catalog and tools authorization', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.listAllTools.mockResolvedValue([])
  })

  it('blocks regular users from reading connected tools and catalog', async () => {
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    expect((await getTools(new NextRequest('http://localhost/api/mcp/tools'))).status).toBe(403)
    expect((await getCatalog(new NextRequest('http://localhost/api/mcp/catalog'))).status).toBe(403)
    expect(mocks.listAllTools).not.toHaveBeenCalled()
  })

  it('allows admins to read connected tools', async () => {
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'admin-1', role: 'admin' })
    expect((await getTools(new NextRequest('http://localhost/api/mcp/tools'))).status).toBe(200)
    expect(mocks.listAllTools).toHaveBeenCalled()
  })
})
