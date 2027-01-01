import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { listPaymentRecords } from '@/lib/payments'

export const dynamic = 'force-dynamic'

// GET /api/admin/payments — 支付流水（仅管理员）
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '需要管理员权限' }, { status: 403 })
  }
  const limit = Number(req.nextUrl.searchParams.get('limit') || 50)
  const payments = await listPaymentRecords(Number.isFinite(limit) ? limit : 50)
  const total = payments.reduce((sum, record) => sum + (record.status === 'paid' ? record.amount : 0), 0)
  return NextResponse.json({ payments, summary: { count: payments.length, totalAmount: Number(total.toFixed(2)) } })
}
