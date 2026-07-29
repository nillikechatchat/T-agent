import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') return NextResponse.json({ error: '需要管理员权限' }, { status: 403 })
  const body = await req.json().catch(() => ({})) as { id?: string }
  if (!body.id) return NextResponse.json({ error: '导出任务 ID 必填' }, { status: 400 })
  const job = await db.telemetryExportJob.update({
    where: { id: body.id },
    data: { status: 'pending', attempts: 0, nextAttemptAt: new Date(), errorSummary: '' },
  })
  return NextResponse.json({ job })
}
