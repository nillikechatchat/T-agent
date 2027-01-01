import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { callBridge } from '@/lib/matrix-proxy'
import { readJsonBody } from '@/lib/json-body'
import { validateMatrixSendInput } from '@/lib/matrix-room-input'

export const dynamic = 'force-dynamic'

// POST /api/matrix/send — 转发到 bridge 发送文本消息
// 请求体：{ roomId, text }
// 返回：{ ok: true, eventId }
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const parsed = await readJsonBody(req)
  if (!parsed.ok) return parsed.response
  const validated = validateMatrixSendInput(parsed.body)
  if (!validated.ok) return NextResponse.json({ error: validated.error }, { status: 400 })
  const body = validated.value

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
