import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { callBridge } from '@/lib/matrix-proxy'
import { readJsonBody } from '@/lib/json-body'
import { validateMatrixCreateRoomInput } from '@/lib/matrix-room-input'

export const dynamic = 'force-dynamic'

// POST /api/matrix/create-room — 转发到 bridge 创建 Matrix 房间
// 请求体：{ name, invitees?, alias?, isPrivate?, topic? }
// 返回：{ ok: true, roomId }
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const parsed = await readJsonBody(req)
  if (!parsed.ok) return parsed.response
  const validated = validateMatrixCreateRoomInput(parsed.body)
  if (!validated.ok) return NextResponse.json({ error: validated.error }, { status: 400 })
  const body = validated.value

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
