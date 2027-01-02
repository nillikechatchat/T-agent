import { describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { promises as fs } from 'node:fs'
import path from 'node:path'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  getWorkspaceInfo: vi.fn(),
  getDefaultToolGuard: vi.fn(),
  loggerError: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/workspace', () => ({ getWorkspaceInfo: mocks.getWorkspaceInfo, clearWorkspace: vi.fn() }))
vi.mock('@/lib/db', () => ({ db: {} }))
vi.mock('@/lib/tool-guard', () => ({ getDefaultToolGuard: mocks.getDefaultToolGuard }))
vi.mock('@/lib/logger', () => ({ logger: { error: mocks.loggerError } }))

import { GET as getWorkspace } from '@/app/api/workspace/route'
import { GET as getRules } from '@/app/api/tool-guard/rules/route'

describe('API error sanitization sweep', () => {
  it('does not expose raw workspace errors', async () => {
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    mocks.getWorkspaceInfo.mockRejectedValue(new Error('/var/lib/app/secret.db failed'))
    const res = await getWorkspace(new NextRequest('http://localhost/api/workspace'))
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: '工作空间操作失败' })
    expect(mocks.loggerError).toHaveBeenCalled()
  })

  it('does not expose raw tool-guard rule errors', async () => {
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'admin-1', role: 'admin' })
    mocks.getDefaultToolGuard.mockImplementation(() => { throw new Error('POLICY_SECRET leaked') })
    const res = await getRules(new NextRequest('http://localhost/api/tool-guard/rules'))
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: '工具规则操作失败' })
    expect(mocks.loggerError).toHaveBeenCalled()
  })

  it('never returns raw exception messages in route response bodies', async () => {
    const root = path.join(process.cwd(), 'src', 'app', 'api')
    const offenders: string[] = []
    const walk = async (dir: string): Promise<void> => {
      const entries = await fs.readdir(dir, { withFileTypes: true })
      for (const entry of entries) {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) {
          await walk(full)
        } else if (entry.name === 'route.ts') {
          const source = await fs.readFile(full, 'utf8')
          if (/NextResponse\.json\(\s*\{\s*error:\s*(?:e|err|error|msg)\.?message\b/.test(source)) {
            offenders.push(path.relative(process.cwd(), full))
          }
        }
      }
    }
    await walk(root)
    expect(offenders).toEqual([])
  })
})
