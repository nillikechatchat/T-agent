import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { readJsonBody } from '@/lib/json-body'
import { listInvoiceRequests, updateInvoiceRequestStatus, type InvoiceStatus } from '@/lib/invoices'
import { recordAudit } from '@/lib/protocol-stack/audit-log'
import { resolveClientIp } from '@/lib/client-ip'
import { parseBoundedText, parseIdFilter } from '@/lib/query-filter-input'

export const dynamic = 'force-dynamic'

// GET /api/admin/invoices — 管理员查看全站发票申请
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '需要管理员权限' }, { status: 403 })
  }
  const rawStatus = parseBoundedText(req.nextUrl.searchParams.get('status'), 32)
  const status: InvoiceStatus | undefined =
    rawStatus === 'pending' || rawStatus === 'issued' || rawStatus === 'rejected'
      ? rawStatus
      : undefined
  const userId = parseIdFilter(req.nextUrl.searchParams.get('userId'))
  const invoices = await listInvoiceRequests(500, { status, userId })
  return NextResponse.json({
    invoices,
    summary: {
      count: invoices.length,
      pending: invoices.filter((item) => item.status === 'pending').length,
      issued: invoices.filter((item) => item.status === 'issued').length,
      rejected: invoices.filter((item) => item.status === 'rejected').length,
    },
  })
}

// PATCH /api/admin/invoices — 更新开票状态
export async function PATCH(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '需要管理员权限' }, { status: 403 })
  }
  const parsed = await readJsonBody<{ id?: string; status?: string; note?: string }>(req)
  if (!parsed.ok) return parsed.response
  const { id, status, note } = parsed.body
  if (typeof id !== 'string' || !id.trim()) {
    return NextResponse.json({ error: '发票申请编号格式错误' }, { status: 400 })
  }
  if (typeof status !== 'string') {
    return NextResponse.json({ error: 'id 与 status（pending/issued/rejected）必填' }, { status: 400 })
  }
  if (note !== undefined && typeof note !== 'string') {
    return NextResponse.json({ error: '备注必须是字符串' }, { status: 400 })
  }
  const allowed: InvoiceStatus[] = ['pending', 'issued', 'rejected']
  if (!id || !status || !allowed.includes(status as InvoiceStatus)) {
    return NextResponse.json({ error: 'id 与 status（pending/issued/rejected）必填' }, { status: 400 })
  }
  const updated = await updateInvoiceRequestStatus(id, status as InvoiceStatus, note)
  if (!updated) return NextResponse.json({ error: '发票申请不存在' }, { status: 404 })
  await recordAudit({
    action: 'invoice.status_changed',
    userId: session.userId,
    resource: `invoice:${updated.id}`,
    details: {
      targetUserId: updated.userId,
      paymentId: updated.paymentId,
      status,
      note: note || '',
    },
    ipAddress: resolveClientIp(req),
    userAgent: req.headers.get('user-agent') || '',
  })
  return NextResponse.json({ ok: true, invoice: updated })
}
