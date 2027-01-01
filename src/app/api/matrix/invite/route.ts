import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { callBridge } from '@/lib/matrix-proxy'
import { readJsonBody } from '@/lib/json-body'
import { validateMatrixInviteInput } from '@/lib/matrix-room-input'

export const dynamic = 'force-dynamic'

// POST /api/matrix/invite — 转发到 bridge 邀请 Matrix 用户进入房间
// 请求体：{ roomId, userId }
// 返回：{ ok: true }
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const parsed = await readJsonBody(req)
  if (!parsed.ok) return parsed.response
  const validated = validateMatrixInviteInput(parsed.body)
  if (!validated.ok) return NextResponse.json({ error: validated.error }, { status: 400 })
  const body = validated.value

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
