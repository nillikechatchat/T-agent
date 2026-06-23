import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { callBridge } from '@/lib/matrix-proxy'

export const dynamic = 'force-dynamic'

// POST /api/matrix/auto-login — 使用平台 DB 中保存的凭据自动登录 Bridge
// 从当前用户 User 表读取 matrixAccessToken + matrixHomeserver，
// 转发到 bridge /api/matrix/login（token 登录模式）。
// 前端「自动登录」按钮调用此接口，无需用户手动输入 token。
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  // 1. 读取当前用户保存的 Matrix 凭据
  const user = await db.user.findUnique({
    where: { id: session.userId },
    select: {
      matrixUserId: true,
      matrixAccessToken: true,
      matrixHomeserver: true,
    },
  })

  if (!user || !user.matrixAccessToken || !user.matrixHomeserver) {
    return NextResponse.json(
      { error: '未保存 Matrix 凭据，请先手动登录一次以保存 token' },
      { status: 400 }
    )
  }

  // 2. 转发到 bridge，用保存的 token 登录
  try {
    const result = await callBridge<{
      ok: boolean
      userId: string
      accessToken: string
      deviceId: string
      homeserver: string
    }>('/api/matrix/login', {
      method: 'POST',
      body: {
        homeserver: user.matrixHomeserver,
        accessToken: user.matrixAccessToken,
      },
    })

    return NextResponse.json({
      ok: true,
      userId: result.userId,
      homeserver: result.homeserver,
      message: '自动登录成功',
    })
  } catch (e) {
    const err = e as Error & { errcode?: string; status?: number }
    return NextResponse.json(
      { error: err.message || '自动登录失败', errcode: err.errcode },
      { status: err.status || 401 }
    )
  }
}
