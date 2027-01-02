import { describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const sessionMock = vi.hoisted(() => ({ requireSession: vi.fn() }))
const registryMock = vi.hoisted(() => ({ search: vi.fn() }))
vi.mock('@/lib/session-guard', () => sessionMock)
vi.mock('@/lib/mcp-v2/registry', () => ({ mcpRegistry: registryMock }))
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn() } }))

import { GET } from '@/app/api/mcp/registry/search/route'

describe('MCP registry search query bounds', () => {
  it('truncates oversized queries before calling the external registry', async () => {
    sessionMock.requireSession.mockResolvedValue({ ok: true, userId: 'user-1' })
    registryMock.search.mockResolvedValue([])
    const longQuery = 'a'.repeat(500)
    const response = await GET(
      new NextRequest(`http://localhost/api/mcp/registry/search?q=${longQuery}&category=${'b'.repeat(200)}`),
    )
    expect(response.status).toBe(200)
    const [query, category] = registryMock.search.mock.calls[0]
    expect(query).toHaveLength(120)
    expect(category).toHaveLength(64)
  })
})
