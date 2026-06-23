import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { callBridge } from '@/lib/matrix-proxy'

export const dynamic = 'force-dynamic'

// POST /api/matrix/create-room — 转发到 bridge 创建 Matrix 房间
// 请求体：{ name, invitees?, alias?, isPrivate?, topic? }
// 返回：{ ok: true, roomId }
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  let body: {
    name?: string
    invitees?: string[]
    alias?: string
    isPrivate?: boolean
    topic?: string
  }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: '请求体格式错误' }, { status: 400 })
  }

  if (!body.name || typeof body.name !== 'string') {
    return NextResponse.json({ error: 'name 不能为空' }, { status: 400 })
  }

  try {
    const result = await callBridge<{ ok: boolean; roomId: string }>(
      '/api/matrix/create-room',
      { method: 'POST', body }
    )
    return NextResponse.json(result, { status: 201 })
  } catch (e) {
    const err = e as Error & { errcode?: string; status?: number }
    return NextResponse.json(
      { error: err.message || '创建房间失败', errcode: err.errcode },
      { status: err.status || 500 }
    )
  }
}
