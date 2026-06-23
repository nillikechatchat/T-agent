import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { callBridge } from '@/lib/matrix-proxy'

export const dynamic = 'force-dynamic'

// POST /api/matrix/invite — 转发到 bridge 邀请 Matrix 用户进入房间
// 请求体：{ roomId, userId }
// 返回：{ ok: true }
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  let body: { roomId?: string; userId?: string }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: '请求体格式错误' }, { status: 400 })
  }

  if (!body.roomId) {
    return NextResponse.json({ error: 'roomId 不能为空' }, { status: 400 })
  }
  if (!body.userId) {
    return NextResponse.json({ error: 'userId 不能为空' }, { status: 400 })
  }

  try {
    const result = await callBridge<{ ok: boolean }>('/api/matrix/invite', {
      method: 'POST',
      body,
    })
    return NextResponse.json(result)
  } catch (e) {
    const err = e as Error & { errcode?: string; status?: number }
    return NextResponse.json(
      { error: err.message || '邀请失败', errcode: err.errcode },
      { status: err.status || 500 }
    )
  }
}
