import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  readJsonBody: vi.fn(),
  createInviteCode: vi.fn(),
  listInviteCodes: vi.fn(),
  setInviteCodeDisabled: vi.fn(),
  recordAudit: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/json-body', () => ({ readJsonBody: mocks.readJsonBody }))
vi.mock('@/lib/invites', () => ({
  createInviteCode: mocks.createInviteCode,
  listInviteCodes: mocks.listInviteCodes,
  setInviteCodeDisabled: mocks.setInviteCodeDisabled,
}))
vi.mock('@/lib/protocol-stack/audit-log', () => ({ recordAudit: mocks.recordAudit }))
vi.mock('@/lib/client-ip', () => ({ resolveClientIp: () => '127.0.0.1' }))

import { GET, POST, PATCH } from '@/app/api/admin/invites/route'

function request(method = 'GET') {
  return new NextRequest('http://localhost/api/admin/invites', {
    method,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('admin invites route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'admin-1', role: 'admin' })
    mocks.listInviteCodes.mockResolvedValue([
      { code: 'ABCD2345', createdBy: 'admin-1', maxUses: 2, usedCount: 1, expiresAt: null, note: '', createdAt: '2027-01-01T00:00:00.000Z' },
      { code: 'DISABLED1', createdBy: 'admin-1', maxUses: 1, usedCount: 0, expiresAt: null, note: '', createdAt: '2027-01-01T00:00:00.000Z', disabled: true },
    ])
    mocks.createInviteCode.mockResolvedValue({
      code: 'NEWCODE1', createdBy: 'admin-1', maxUses: 1, usedCount: 0, expiresAt: null, note: '', createdAt: '2027-01-01T00:00:00.000Z',
    })
    mocks.setInviteCodeDisabled.mockResolvedValue({
      code: 'DISABLED1', createdBy: 'admin-1', maxUses: 1, usedCount: 0, expiresAt: null, note: '', createdAt: '2027-01-01T00:00:00.000Z', disabled: false,
    })
    mocks.readJsonBody.mockResolvedValue({ ok: true, body: {} })
    mocks.recordAudit.mockResolvedValue(undefined)
  })

  it('普通用户返回 403', async () => {
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    expect((await GET(request())).status).toBe(403)
    expect((await POST(request('POST'))).status).toBe(403)
    expect((await PATCH(request('PATCH'))).status).toBe(403)
  })

  it('返回邀请码与汇总统计', async () => {
    const res = await GET(request())
    expect(res.status).toBe(200)
    expect((await res.json()).summary).toEqual({ total: 2, active: 1, used: 1, disabled: 1 })
  })

  it('停用与恢复邀请码写审计', async () => {
    mocks.readJsonBody.mockResolvedValue({ ok: true, body: { code: 'DISABLED1', disabled: false } })
    const res = await PATCH(request('PATCH'))
    expect(res.status).toBe(200)
    expect(mocks.setInviteCodeDisabled).toHaveBeenCalledWith('DISABLED1', false)
    expect(mocks.recordAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'billing.invite_updated',
      resource: 'invite:DISABLED1',
    }))
  })

  it('拒绝非法邀请码创建参数', async () => {
    mocks.readJsonBody.mockResolvedValue({ ok: true, body: { maxUses: 0 } })
    expect((await POST(request('POST'))).status).toBe(400)

    mocks.readJsonBody.mockResolvedValue({ ok: true, body: { expiresInDays: 99999 } })
    expect((await POST(request('POST'))).status).toBe(400)

    mocks.readJsonBody.mockResolvedValue({ ok: true, body: { note: 'x'.repeat(201) } })
    expect((await POST(request('POST'))).status).toBe(400)
    expect(mocks.createInviteCode).not.toHaveBeenCalled()
  })
})
