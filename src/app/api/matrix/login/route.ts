import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { callBridge } from '@/lib/matrix-proxy'
import { readJsonBody } from '@/lib/json-body'
import { validateMatrixLoginInput } from '@/lib/matrix-input'

export const dynamic = 'force-dynamic'

// POST /api/matrix/login — 转发到 bridge 登录 Matrix
// 请求体：{ homeserver, username, password } 或 { homeserver, accessToken }
// 成功后把 matrixUserId / matrixAccessToken / matrixHomeserver 存到当前用户的 User 记录
// 返回：bridge 的 LoginResponse（含 userId / accessToken / deviceId / homeserver）
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const parsed = await readJsonBody(req)
  if (!parsed.ok) return parsed.response
  const validated = validateMatrixLoginInput(parsed.body)
  if (!validated.ok) return NextResponse.json({ error: validated.error }, { status: 400 })
  const body = validated.value

  try {
    const result = await callBridge<{
      ok: boolean
      userId: string
      accessToken: string
      deviceId: string
      homeserver: string
    }>('/api/matrix/login', { method: 'POST', body })

    // 登录成功：把 Matrix 凭据持久化到当前用户的 User 记录
    try {
      await db.user.update({
        where: { id: session.userId },
        data: {
          matrixUserId: result.userId,
          matrixAccessToken: result.accessToken,
          matrixHomeserver: result.homeserver,
        },
      })
    } catch (e) {
      // DB 更新失败不影响 bridge 已登录的事实，仅记录日志
      console.error('[matrix/login] 持久化 Matrix 凭据失败:', e)
    }

    return NextResponse.json(result)
  } catch (e) {
    const err = e as Error & { errcode?: string; status?: number }
    return NextResponse.json(
      { error: err.message || '登录失败', errcode: err.errcode },
      { status: err.status || 401 }
    )
  }
}
