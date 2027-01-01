import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') return NextResponse.json({ error: '需要管理员权限' }, { status: 403 })
  const body = await req.json().catch(() => null) as { id?: unknown } | null
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      typeof body.id !== 'string' || !body.id.trim()) {
    return NextResponse.json({ error: '导出任务 ID 必填' }, { status: 400 })
  }
  const existing = await db.telemetryExportJob.findUnique({ where: { id: body.id } })
  if (!existing) return NextResponse.json({ error: '导出任务不存在' }, { status: 404 })
  if (existing.status !== 'failed' && existing.status !== 'dead_letter') {
    return NextResponse.json({ error: '只能重试失败或进入死信队列的导出任务' }, { status: 409 })
  }
  const job = await db.telemetryExportJob.update({
    where: { id: body.id, status: existing.status },
    data: { status: 'pending', attempts: 0, nextAttemptAt: new Date(), errorSummary: '' },
  })
  return NextResponse.json({ job })
}
