import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { callBridge } from '@/lib/matrix-proxy'

export const dynamic = 'force-dynamic'

// GET /api/matrix/rooms — 转发到 bridge 获取已加入房间列表
// 返回：{ ok: true, rooms: JoinedRoom[] }
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const result = await callBridge<{
      ok: boolean
      rooms: Array<{
        roomId: string
        alias: string | null
        name: string | null
        topic: string | null
        memberCount: number
        lastMessage: string | null
        lastMessageAt: number | null
      }>
    }>('/api/matrix/rooms', { method: 'GET' })
    return NextResponse.json(result)
  } catch (e) {
    const err = e as Error & { errcode?: string; status?: number }
    return NextResponse.json(
      { error: err.message || '获取房间列表失败', errcode: err.errcode },
      { status: err.status || 500 }
    )
  }
}
