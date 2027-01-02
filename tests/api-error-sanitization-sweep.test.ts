import { describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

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
})
