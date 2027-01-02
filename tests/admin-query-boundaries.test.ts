import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  listPaymentRecords: vi.fn(),
  paymentRecordsToCsv: vi.fn(() => 'csv'),
  queryAuditLogs: vi.fn(),
  auditLogsToCsv: vi.fn(() => 'csv'),
  getBusinessMetrics: vi.fn(),
  businessMetricsToCsv: vi.fn(() => 'csv'),
  listInvoiceRequests: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/payments', () => ({
  listPaymentRecords: mocks.listPaymentRecords,
  paymentRecordsToCsv: mocks.paymentRecordsToCsv,
}))
vi.mock('@/lib/protocol-stack/audit-log', () => ({
  queryAuditLogs: mocks.queryAuditLogs,
}))
vi.mock('@/lib/audit-log-csv', () => ({
  AUDIT_FAILURE_ACTIONS: ['auth.login.failed'],
  auditLogsToCsv: mocks.auditLogsToCsv,
}))
vi.mock('@/lib/business-metrics', () => ({ getBusinessMetrics: mocks.getBusinessMetrics }))
vi.mock('@/lib/business-metrics-csv', () => ({ businessMetricsToCsv: mocks.businessMetricsToCsv }))
vi.mock('@/lib/invoices', () => ({ listInvoiceRequests: mocks.listInvoiceRequests }))

import { GET as getAdminPayments } from '@/app/api/admin/payments/route'
import { GET as getAdminPaymentsExport } from '@/app/api/admin/payments/export/route'
import { GET as getAdminBusinessExport } from '@/app/api/admin/business-metrics/export/route'
import { GET as getAdminInvoices } from '@/app/api/admin/invoices/route'
import { GET as getAuditLogs } from '@/app/api/audit-logs/route'
import { GET as getAuditLogsExport } from '@/app/api/audit-logs/export/route'
import {
  parseBoundedInt,
  parseBoundedText,
  parseDateFilter,
  parseIdFilter,
  parsePaymentStatusFilter,
} from '@/lib/query-filter-input'

function req(path: string) {
  return new NextRequest(`http://localhost${path}`)
}

describe('admin query and export boundaries', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'admin-1', role: 'admin' })
    mocks.listPaymentRecords.mockResolvedValue([])
    mocks.queryAuditLogs.mockResolvedValue([])
    mocks.getBusinessMetrics.mockResolvedValue({})
    mocks.listInvoiceRequests.mockResolvedValue([])
  })

  it('blocks anonymous and non-admin callers on all admin query/export routes', async () => {
    const handlers = [
      getAdminPayments,
      getAdminPaymentsExport,
      getAdminBusinessExport,
      getAdminInvoices,
      getAuditLogs,
      getAuditLogsExport,
    ]
    mocks.requireSession.mockResolvedValue({ ok: false, response: new Response('', { status: 401 }) })
    for (const handler of handlers) {
      expect((await handler(req('/api/admin/payments'))).status).toBe(401)
    }
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    for (const handler of handlers) {
      expect((await handler(req('/api/admin/payments'))).status).toBe(403)
    }
    expect(mocks.listPaymentRecords).not.toHaveBeenCalled()
    expect(mocks.queryAuditLogs).not.toHaveBeenCalled()
    expect(mocks.getBusinessMetrics).not.toHaveBeenCalled()
    expect(mocks.listInvoiceRequests).not.toHaveBeenCalled()
  })

  it('caps export limits and sanitizes filter values', async () => {
    const longValue = 'x'.repeat(500)
    await getAdminPaymentsExport(req(`/api/admin/payments/export?limit=999999&userId=${longValue}&status=paid&provider=${longValue}`))
    expect(mocks.listPaymentRecords).toHaveBeenCalledWith(1000, {
      userId: undefined,
      status: 'paid',
      provider: undefined,
    })

    await getAdminBusinessExport(req('/api/admin/business-metrics/export?days=99999'))
    expect(mocks.getBusinessMetrics).toHaveBeenCalledWith({ windowDays: 365 })

    await getAuditLogsExport(req(`/api/audit-logs/export?limit=999999&agentId=${longValue}&since=not-a-date`))
    expect(mocks.queryAuditLogs).toHaveBeenCalledWith(expect.objectContaining({
      agentId: undefined,
      since: undefined,
      limit: 5000,
      maxLimit: 5000,
    }))

    await getAuditLogs(req('/api/audit-logs?limit=-10&until=9999-99-99'))
    expect(mocks.queryAuditLogs).toHaveBeenLastCalledWith(expect.objectContaining({
      limit: 1,
      until: undefined,
    }))

    await getAdminInvoices(req(`/api/admin/invoices?status=${longValue}&userId=${longValue}`))
    expect(mocks.listInvoiceRequests).toHaveBeenCalledWith(500, { status: undefined, userId: undefined })
  })

  it('normalizes bounded query primitives', () => {
    expect(parseBoundedInt('999', 50, 1, 200)).toBe(200)
    expect(parseBoundedInt('NaN', 50, 1, 200)).toBe(50)
    expect(parseBoundedText('  abc  ', 10)).toBe('abc')
    expect(parseBoundedText('x'.repeat(11), 10)).toBeUndefined()
    expect(parseIdFilter('a'.repeat(129))).toBeUndefined()
    expect(parsePaymentStatusFilter('REFUNDED')).toBeUndefined()
    expect(parsePaymentStatusFilter('refunded')).toBe('refunded')
    expect(parseDateFilter('2026-01-01')?.getUTCFullYear()).toBe(2026)
    expect(parseDateFilter('not-a-date')).toBeUndefined()
  })
})
