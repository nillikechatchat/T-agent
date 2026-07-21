import { NextRequest, NextResponse } from 'next/server'
import { localRuntime } from '@/lib/local-runtime'
import { requireSession } from '@/lib/session-guard'
import { requireAgentAccess } from '@/lib/agent-access'

export const dynamic = 'force-dynamic'

// 运行时统计：记忆 + 做梦
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentAccess(id, session)) return NextResponse.json({ error: '未找到' }, { status: 404 })
  const stats = await localRuntime.getStats(id)
  return NextResponse.json({ stats })
}
