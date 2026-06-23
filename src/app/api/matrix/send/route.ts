import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { callBridge } from '@/lib/matrix-proxy'

export const dynamic = 'force-dynamic'

// POST /api/matrix/send — 转发到 bridge 发送文本消息
// 请求体：{ roomId, text }
// 返回：{ ok: true, eventId }
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  let body: { roomId?: string; text?: string }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: '请求体格式错误' }, { status: 400 })
  }

  if (!body.roomId) {
    return NextResponse.json({ error: 'roomId 不能为空' }, { status: 400 })
  }
  if (typeof body.text !== 'string' || body.text.length === 0) {
    return NextResponse.json({ error: 'text 不能为空' }, { status: 400 })
  }

  try {
    const result = await callBridge<{ ok: boolean; eventId: string }>(
      '/api/matrix/send',
      { method: 'POST', body }
    )
    return NextResponse.json(result)
  } catch (e) {
    const err = e as Error & { errcode?: string; status?: number }
    return NextResponse.json(
      { error: err.message || '发送失败', errcode: err.errcode },
      { status: err.status || 500 }
    )
  }
}
