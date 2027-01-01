import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { callBridge } from '@/lib/matrix-proxy'
import { readJsonBody } from '@/lib/json-body'
import { validateMatrixRegisterInput } from '@/lib/matrix-input'

export const dynamic = 'force-dynamic'

// POST /api/matrix/register — 转发到 bridge 注册新 Bot 用户
// 请求体：{ username, password, homeserver?, displayName? }
// 注意：homeserver 可选，若未提供则使用 bridge 当前已连接的 homeserver
// 返回：{ ok: true, userId, accessToken, deviceId }
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const parsed = await readJsonBody(req)
  if (!parsed.ok) return parsed.response
  const validated = validateMatrixRegisterInput(parsed.body)
  if (!validated.ok) return NextResponse.json({ error: validated.error }, { status: 400 })
  const body = validated.value

  try {
    const result = await callBridge<{
      ok: boolean
      userId: string
      accessToken: string
      deviceId: string
    }>('/api/matrix/register', { method: 'POST', body })
    return NextResponse.json(result, { status: 201 })
  } catch (e) {
    const err = e as Error & { errcode?: string; status?: number }
    return NextResponse.json(
      { error: err.message || '注册失败', errcode: err.errcode },
      { status: err.status || 400 }
    )
  }
}
