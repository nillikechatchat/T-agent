import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { isBoundedToolArgs } from '@/lib/tool-call-input'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  getDefaultToolGuard: vi.fn(),
  check: vi.fn(),
  callTool: vi.fn(),
  rateLimit: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/tool-guard', () => ({ getDefaultToolGuard: mocks.getDefaultToolGuard }))
vi.mock('@/lib/mcp-client', () => ({ mcpClientManager: { callTool: mocks.callTool } }))
vi.mock('@/lib/rate-limit', () => ({
  rateLimit: mocks.rateLimit,
  mcpRateLimit: mocks.rateLimit,
}))

import { POST as guardPost } from '@/app/api/tool-guard/check/route'
import { POST as mcpPost } from '@/app/api/mcp/call/route'

const userSession = { ok: true, userId: 'user-1', role: 'user' }
const adminSession = { ok: true, userId: 'admin-1', role: 'admin' }

function jsonRequest(url: string, body: unknown) {
  return new NextRequest(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

describe('tool call input boundaries', () => {
  it('rejects oversized, deep, cyclic, or non-object args', () => {
    expect(isBoundedToolArgs({ ok: true })).toBe(true)
    expect(isBoundedToolArgs(undefined)).toBe(true)
    expect(isBoundedToolArgs([])).toBe(false)
    expect(isBoundedToolArgs({ blob: 'x'.repeat(40_000) })).toBe(false)
    expect(isBoundedToolArgs({ blob: 'x'.repeat(20_000) }, 1_000)).toBe(false)

    let deep: Record<string, unknown> = { leaf: 1 }
    for (let index = 0; index < 12; index++) deep = { child: deep }
    expect(isBoundedToolArgs(deep)).toBe(false)

    const cyclic: Record<string, unknown> = {}
    cyclic.self = cyclic
    expect(isBoundedToolArgs(cyclic)).toBe(false)
  })
})

describe('tool-guard check and MCP call boundaries', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue(userSession)
    mocks.rateLimit.mockResolvedValue(null)
    mocks.getDefaultToolGuard.mockResolvedValue({ check: mocks.check })
    mocks.check.mockResolvedValue({ allowed: true })
    mocks.callTool.mockResolvedValue({ content: [] })
  })

  it('bounds tool-guard args and toolName', async () => {
    const oversized = await guardPost(jsonRequest('http://localhost/api/tool-guard/check', {
      toolName: 'read_file', args: { text: 'x'.repeat(40_000) },
    }))
    expect(oversized.status).toBe(400)
    expect(mocks.check).not.toHaveBeenCalled()

    const ok = await guardPost(jsonRequest('http://localhost/api/tool-guard/check', {
      toolName: 'read_file', args: { path: 'README.md' },
    }))
    expect(ok.status).toBe(200)
    expect(mocks.check).toHaveBeenCalledWith('read_file', { path: 'README.md' })
  })

  it('restricts direct MCP calls to admins and bounds args', async () => {
    const denied = await mcpPost(jsonRequest('http://localhost/api/mcp/call', {
      serverId: 'srv', toolName: 'shell', args: {},
    }))
    expect(denied.status).toBe(403)
    expect(mocks.callTool).not.toHaveBeenCalled()

    mocks.requireSession.mockResolvedValue(adminSession)
    const oversized = await mcpPost(jsonRequest('http://localhost/api/mcp/call', {
      serverId: 'srv', toolName: 'shell', args: { script: 'x'.repeat(40_000) },
    }))
    expect(oversized.status).toBe(400)
    expect(mocks.callTool).not.toHaveBeenCalled()

    const ok = await mcpPost(jsonRequest('http://localhost/api/mcp/call', {
      serverId: 'srv', toolName: 'shell', args: { script: 'pwd' },
    }))
    expect(ok.status).toBe(200)
    expect(mocks.callTool).toHaveBeenCalledWith('srv', 'shell', { script: 'pwd' })
  })
})
