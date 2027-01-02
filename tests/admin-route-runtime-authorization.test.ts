import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const sessionMock = vi.hoisted(() => ({ requireSession: vi.fn() }))
vi.mock('@/lib/session-guard', () => sessionMock)
vi.mock('@/lib/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
  createNamedLogger: () => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() }),
}))
vi.mock('@/lib/api-response-metrics', () => ({ withApiMetrics: (_req: unknown, res: unknown) => res }))
vi.mock('@/lib/metrics', () => ({ getMetrics: vi.fn() }))
vi.mock('@/lib/mcp-client', () => ({ mcpClientManager: { listAllTools: vi.fn() } }))
vi.mock('@/lib/mcp-catalog', () => ({
  getAllMcpServers: vi.fn(),
  getMcpServersByCategory: vi.fn(),
  searchMcpServers: vi.fn(),
  getActiveMcpServers: vi.fn(),
  MCP_STATS: {},
  MCP_CATEGORY_LABELS: {},
}))
vi.mock('@/lib/db', () => ({
  db: {
    auditLog: { findMany: vi.fn(), count: vi.fn() },
    paymentRecord: { findMany: vi.fn(), count: vi.fn() },
    skill: { count: vi.fn(), findMany: vi.fn() },
  },
}))
vi.mock('@/lib/tool-circuit-breaker', () => ({ getAllCircuitBreakers: vi.fn() }))
vi.mock('@/lib/openapi', () => ({ openapiSpec: { openapi: '3.0.0', info: { title: 'T-agent', version: 'test' }, paths: {} } }))

const routes = [
  ['/api/api-docs', () => import('@/app/api/api-docs/route')],
  ['/api/openapi.json', () => import('@/app/api/openapi.json/route')],
  ['/api/metrics', () => import('@/app/api/metrics/route')],
  ['/api/mcp/tools', () => import('@/app/api/mcp/tools/route')],
  ['/api/mcp/catalog', () => import('@/app/api/mcp/catalog/route')],
  ['/api/tools/circuit-breaker', () => import('@/app/api/tools/circuit-breaker/route')],
  ['/api/skills/stats', () => import('@/app/api/skills/stats/route')],
  ['/api/audit-logs', () => import('@/app/api/audit-logs/route')],
] as const

describe('admin-only routes runtime authorization', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns 401 for anonymous requests', async () => {
    sessionMock.requireSession.mockResolvedValue({
      ok: false,
      response: new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 }),
    })
    for (const [path, load] of routes) {
      const mod = await load()
      const get = (mod as { GET: (req: NextRequest) => Promise<Response> }).GET
      const res = await get(new NextRequest(`http://localhost${path}`))
      expect(res.status, path).toBe(401)
    }
  })

  it('returns 403 for authenticated non-admin users', async () => {
    sessionMock.requireSession.mockResolvedValue({
      ok: true,
      userId: 'user-1',
      username: 'alice',
      role: 'user',
    })
    for (const [path, load] of routes) {
      const mod = await load()
      const get = (mod as { GET: (req: NextRequest) => Promise<Response> }).GET
      const res = await get(new NextRequest(`http://localhost${path}`))
      expect(res.status, path).toBe(403)
    }
  })
})
