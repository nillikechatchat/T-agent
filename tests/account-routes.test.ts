import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  exportAccountData: vi.fn(),
  deleteOwnAccount: vi.fn(),
  recordAudit: vi.fn(),
  signDownloadToken: vi.fn(),
  verifyDownloadToken: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/account-data', () => ({
  exportAccountData: mocks.exportAccountData,
  deleteOwnAccount: mocks.deleteOwnAccount,
}))
vi.mock('@/lib/download-token', () => ({
  signDownloadToken: mocks.signDownloadToken,
  verifyDownloadToken: mocks.verifyDownloadToken,
}))
vi.mock('@/lib/protocol-stack/audit-log', () => ({ recordAudit: mocks.recordAudit }))
vi.mock('@/lib/client-ip', () => ({ resolveClientIp: () => '127.0.0.1' }))

import { POST as signExport } from '@/app/api/account/export/route'
import { GET as exportFile } from '@/app/api/account/download/file/route'
import { DELETE as deleteAccount } from '@/app/api/account/route'

const session = { ok: true, userId: 'u1', role: 'user', username: 'alice' }

describe('account routes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue(session)
    mocks.signDownloadToken.mockReturnValue('signed-token')
    mocks.verifyDownloadToken.mockReturnValue('u1')
    mocks.exportAccountData.mockResolvedValue({
      schemaVersion: 1,
      exportedAt: '2027-03-01T00:00:00.000Z',
      account: { id: 'u1', username: 'alice', email: '', role: 'user', status: 'active', createdAt: new Date() },
      counts: { agents: 1 },
    })
    mocks.deleteOwnAccount.mockResolvedValue({ ok: true })
    mocks.recordAudit.mockResolvedValue(undefined)
  })

  it('signs an export url for the logged in user', async () => {
    const res = await signExport(new NextRequest('http://localhost/api/account/export', { method: 'POST' }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ url: '/api/account/download/file?token=signed-token', expiresInSeconds: 300 })
    expect(mocks.signDownloadToken).toHaveBeenCalledWith('account-export', 'u1')
  })

  it('requires a valid download token', async () => {
    mocks.verifyDownloadToken.mockReturnValue(null)
    const res = await exportFile(new NextRequest('http://localhost/api/account/download/file?token=bad'))
    expect(res.status).toBe(403)
  })

  it('returns JSON attachment with download headers', async () => {
    const res = await exportFile(new NextRequest('http://localhost/api/account/download/file?token=signed-token'))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-disposition')).toContain('t-agent-account-alice')
    expect((await res.json()).account.username).toBe('alice')
  })

  it('sanitizes username in export filename', async () => {
    mocks.exportAccountData.mockResolvedValueOnce({
      schemaVersion: 1,
      exportedAt: '2027-03-01T00:00:00.000Z',
      account: { id: 'u2', username: 'a"b;c\\d\r\ne', email: '', role: 'user', status: 'active', createdAt: new Date() },
      counts: {},
    })
    const res = await exportFile(new NextRequest('http://localhost/api/account/download/file?token=signed-token'))
    expect(res.headers.get('content-disposition')).toBe(
      'attachment; filename="t-agent-account-a_b_c_d__e-2027-03-01.json"',
    )
  })

  it('deletes the account and clears cookies', async () => {
    const res = await deleteAccount(new NextRequest('http://localhost/api/account', { method: 'DELETE' }))
    expect(res.status).toBe(200)
    expect(mocks.deleteOwnAccount).toHaveBeenCalledWith('u1')
    expect(mocks.recordAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'user.delete',
      details: { selfService: true },
    }))
    expect(res.headers.getSetCookie().join(';')).toContain('t-agent-session=')
  })

  it('rejects deleting the last admin', async () => {
    mocks.deleteOwnAccount.mockResolvedValue({ ok: false, code: 'LAST_ADMIN' })
    const res = await deleteAccount(new NextRequest('http://localhost/api/account', { method: 'DELETE' }))
    expect(res.status).toBe(400)
  })

  it('requires authentication for all account routes', async () => {
    mocks.requireSession.mockResolvedValue({
      ok: false,
      response: new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 }),
    })
    expect((await signExport(new NextRequest('http://localhost/x', { method: 'POST' }))).status).toBe(401)
    expect((await deleteAccount(new NextRequest('http://localhost/x', { method: 'DELETE' }))).status).toBe(401)
    expect(mocks.verifyDownloadToken).not.toHaveBeenCalled()
  })
})
