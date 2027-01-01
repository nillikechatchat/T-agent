import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  queryAuditLogs: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({
  requireSession: mocks.requireSession,
}))

vi.mock('@/lib/protocol-stack/audit-log', () => ({
  queryAuditLogs: mocks.queryAuditLogs,
}))

import { GET as exportAuditLogs } from '@/app/api/audit-logs/export/route'
import { GET as listAuditLogs } from '@/app/api/audit-logs/route'
import { AUDIT_FAILURE_ACTIONS, auditLogsToCsv } from '@/lib/audit-log-csv'

const adminSession = { ok: true, userId: 'admin-1', username: 'admin', role: 'admin' }
const userSession = { ok: true, userId: 'user-1', username: 'alice', role: 'user' }

function request(url: string): NextRequest {
  return new NextRequest(url, { method: 'GET' })
}

describe('auditLogsToCsv', () => {
  it('输出 BOM、表头与按类别映射的记录', () => {
    const csv = auditLogsToCsv([
      {
        createdAt: '2026-01-02T03:04:05.000Z',
        action: 'billing.plan_changed',
        userId: 'u1',
        resource: 'user:u1',
        ipAddress: '127.0.0.1',
        details: '{"toPlanId":"pro"}',
      },
    ])
    expect(csv.startsWith('\uFEFF')).toBe(true)
    expect(csv).toContain('时间(UTC),动作,类别,操作者ID,智能体ID,资源,IP,User-Agent,详情')
    expect(csv).toContain('2026-01-02T03:04:05.000Z,billing.plan_changed,计费,u1,,user:u1,127.0.0.1,,')
  })

  it('转义逗号、引号、换行并防止公式注入', () => {
    const csv = auditLogsToCsv([
      {
        createdAt: '2026-01-02T03:04:05.000Z',
        action: 'auth.login.failed',
        resource: 'a,b',
        userAgent: 'agent "quoted"\nline',
        details: '=SUM(A1:A2)',
      },
    ])
    expect(csv).toContain('"a,b"')
    expect(csv).toContain('"agent ""quoted""\nline"')
    expect(csv).toContain("'=SUM(A1:A2)")
  })
})

describe('/api/audit-logs/export', () => {
  beforeEach(() => {
    mocks.requireSession.mockReset().mockResolvedValue(adminSession)
    mocks.queryAuditLogs.mockReset().mockResolvedValue([
      {
        createdAt: new Date('2026-01-02T03:04:05.000Z'),
        action: 'auth.login.failed',
        userId: 'u1',
        agentId: '',
        resource: '',
        ipAddress: '1.2.3.4',
        userAgent: 'ua',
        details: '{}',
      },
    ])
  })

  it('非管理员返回 403', async () => {
    mocks.requireSession.mockResolvedValue(userSession)
    const res = await exportAuditLogs(request('http://localhost/api/audit-logs/export'))
    expect(res.status).toBe(403)
    expect(mocks.queryAuditLogs).not.toHaveBeenCalled()
  })

  it('按时间范围、类别前缀与失败事件过滤并返回 CSV', async () => {
    const res = await exportAuditLogs(request(
      'http://localhost/api/audit-logs/export?actionPrefix=auth.&since=2026-01-01T00:00:00.000Z&until=2026-01-03T00:00:00.000Z&limit=3000'
    ))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('text/csv')
    expect(res.headers.get('content-disposition')).toContain('t-agent-audit-logs-')
    expect(mocks.queryAuditLogs).toHaveBeenCalledWith({
      agentId: undefined,
      userId: undefined,
      action: undefined,
      actionPrefix: 'auth.',
      actions: undefined,
      since: new Date('2026-01-01T00:00:00.000Z'),
      until: new Date('2026-01-03T00:00:00.000Z'),
      limit: 3000,
      maxLimit: 5000,
    })
    const body = await res.text()
    expect(body).toContain('auth.login.failed')
    expect(body).toContain('1.2.3.4')
  })

  it('failures=1 时只导出失败类事件', async () => {
    await exportAuditLogs(request('http://localhost/api/audit-logs/export?failures=1'))
    expect(mocks.queryAuditLogs).toHaveBeenCalledWith(expect.objectContaining({
      actions: AUDIT_FAILURE_ACTIONS,
    }))
  })

  it('limit 被限制在 1-5000', async () => {
    await exportAuditLogs(request('http://localhost/api/audit-logs/export?limit=99999'))
    expect(mocks.queryAuditLogs).toHaveBeenCalledWith(expect.objectContaining({ limit: 5000 }))
  })
})

describe('/api/audit-logs 列表筛选', () => {
  beforeEach(() => {
    mocks.requireSession.mockReset().mockResolvedValue(adminSession)
    mocks.queryAuditLogs.mockReset().mockResolvedValue([])
  })

  it('透传 failures、actionPrefix、since 与 until', async () => {
    await listAuditLogs(request(
      'http://localhost/api/audit-logs?failures=1&since=2026-01-01T00:00:00.000Z&until=bad-date&limit=abc'
    ))
    expect(mocks.queryAuditLogs).toHaveBeenCalledWith({
      agentId: undefined,
      userId: undefined,
      action: undefined,
      actionPrefix: undefined,
      actions: AUDIT_FAILURE_ACTIONS,
      since: new Date('2026-01-01T00:00:00.000Z'),
      until: undefined,
      limit: 100,
    })
  })
})
