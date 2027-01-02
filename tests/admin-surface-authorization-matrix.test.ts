import { describe, expect, it } from 'vitest'
import { NextRequest } from 'next/server'

const ADMIN_ONLY_ROUTES = [
  '/api/api-docs',
  '/api/openapi.json',
  '/api/metrics',
  '/api/mcp/tools',
  '/api/mcp/catalog',
  '/api/tool-guard/rules',
  '/api/admin/payments',
  '/api/admin/payments/export',
  '/api/admin/business-metrics',
  '/api/admin/business-metrics/export',
  '/api/admin/invoices',
  '/api/admin/invites',
  '/api/admin/promos',
  '/api/admin/user-plans',
  '/api/audit-logs',
  '/api/audit-logs/export',
  '/api/tools/circuit-breaker',
  '/api/skills/stats',
  '/api/skills/initialize',
  '/api/system/backups',
  '/api/system/update/perform',
]

describe('admin-only API authorization matrix', () => {
  it('declares admin-only routes covered by handler or proxy guards', async () => {
    const fs = await import('node:fs/promises')
    const path = await import('node:path')
    for (const route of ADMIN_ONLY_ROUTES) {
      const file = path.join(process.cwd(), 'src', 'app', 'api', `${route.replace(/^\/api\//, '')}`, 'route.ts')
      const source = await fs.readFile(file, 'utf8')
      expect(source, `${route} must enforce requireSession`).toContain('requireSession')
      expect(
        source.includes("session.role !== 'admin'"),
        `${route} must enforce admin role`,
      ).toBe(true)
    }
  })

  it('keeps documentation routes out of proxy public paths', async () => {
    const fs = await import('node:fs/promises')
    const path = await import('node:path')
    const proxy = await fs.readFile(path.join(process.cwd(), 'src', 'proxy.ts'), 'utf8')
    expect(proxy).not.toContain("'/api/api-docs'")
    expect(proxy).not.toContain("'/api/openapi.json'")
    expect(new NextRequest('http://localhost/api/api-docs').nextUrl.pathname).toBe('/api/api-docs')
  })
})
