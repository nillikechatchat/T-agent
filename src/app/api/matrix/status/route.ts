import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { callBridge, isBridgeHealthy } from '@/lib/matrix-proxy'

export const dynamic = 'force-dynamic'

// GET /api/matrix/status — 综合展示 Matrix 桥接状态
// 返回结构融合了：
//   1. bridge 服务的 BridgeStatus（connected / message / deviceId）
//   2. 当前用户 User 表中持久化的 matrixUserId / matrixHomeserver
//   3. bridge 服务本身的健康状态（是否可达）
// 这样前端即使 bridge 未启动，也能展示用户已保存的 Matrix 配置
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  // 1. 取当前用户持久化的 Matrix 凭据
  const user = await db.user.findUnique({
    where: { id: session.userId },
    select: {
      matrixUserId: true,
      matrixHomeserver: true,
      // 不返回 matrixAccessToken（敏感）
    },
  })

  // 2. 探测 bridge 是否可达（2s 超时）
  const bridgeReachable = await isBridgeHealthy()

  // 3. 拉取 bridge 的运行时状态
  let bridgeStatus: {
    ok: boolean
    connected: boolean
    userId: string
    homeserver: string
    deviceId: string
    message: string
  } | null = null
  let bridgeError: string | null = null

  if (bridgeReachable) {
    try {
      bridgeStatus = await callBridge<{
        ok: boolean
        connected: boolean
        userId: string
        homeserver: string
        deviceId: string
        message: string
      }>('/api/matrix/status', { method: 'GET' })
    } catch (e) {
      bridgeError = (e as Error).message
    }
  } else {
    bridgeError = 'Matrix Bridge 服务不可达（端口 3004 未监听），请先启动 mini-service'
  }

  return NextResponse.json({
    ok: true,
    // 平台 DB 中持久化的状态
    savedUserId: user?.matrixUserId || '',
    savedHomeserver: user?.matrixHomeserver || '',
    hasSavedCredentials: !!(user && user.matrixUserId && user.matrixHomeserver),
    // bridge 服务运行时状态
    bridgeReachable,
    bridgeStatus,
    bridgeError,
  })
}
