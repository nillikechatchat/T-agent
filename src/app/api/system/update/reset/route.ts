import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { resetUpdateState } from '@/lib/updater'

export const dynamic = 'force-dynamic'

// 重置更新状态：允许重试更新
// 仅 admin 可执行
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  if (session.role !== 'admin') {
    return NextResponse.json({ error: '仅管理员可重置更新状态' }, { status: 403 })
  }

  resetUpdateState()
  return NextResponse.json({ ok: true, message: '更新状态已重置' })
}
