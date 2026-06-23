// ====================================================
// 平台 API 调用工具
// Bridge → 平台后端（http://localhost:3000 或 PLATFORM_URL）
// ====================================================

/** 平台后端地址（默认本机 Next.js，可通过环境变量覆盖） */
const PLATFORM_URL =
  process.env.PLATFORM_URL || 'http://localhost:3000'

/** Bridge → 平台的共享密钥（与平台 MATRIX_INCOMING_SECRET 一致） */
const BRIDGE_SECRET = process.env.MATRIX_INCOMING_SECRET || ''

/**
 * 通知平台收到外部 Matrix 消息。
 * POST 到平台 /api/matrix/incoming，带 x-matrix-bridge-secret header。
 *
 * @param message 外部 Matrix 消息载荷
 */
export async function notifyIncoming(message: {
  bridgeEventId?: string
  eventId?: string
  roomId?: string
  roomAlias?: string | null
  sender?: string
  senderDisplayName?: string | null
  senderAvatarUrl?: string | null
  body?: string
  msgtype?: string
  originServerTs?: number
  fromExternal?: boolean
}): Promise<{ ok: boolean } | null> {
  try {
    const res = await fetch(`${PLATFORM_URL}/api/matrix/incoming`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(BRIDGE_SECRET
          ? { 'x-matrix-bridge-secret': BRIDGE_SECRET }
          : {}),
      },
      body: JSON.stringify({ ...message, fromExternal: true }),
      signal: AbortSignal.timeout(10000),
    })
    if (!res.ok) {
      console.error(
        `[platform-api] notifyIncoming 平台返回 ${res.status} ${res.statusText}`
      )
      return null
    }
    return (await res.json()) as { ok: boolean }
  } catch (e) {
    console.error('[platform-api] notifyIncoming 失败:', (e as Error).message)
    return null
  }
}

/**
 * 通过平台后端向 Matrix 房间发送消息（平台会再转发回 bridge /api/matrix/send）。
 * 用于 incoming 处理后回复用户。
 */
export async function sendViaPlatform(
  roomId: string,
  text: string
): Promise<{ ok: boolean; eventId?: string } | null> {
  try {
    const res = await fetch(`${PLATFORM_URL}/api/matrix/send`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(BRIDGE_SECRET
          ? { 'x-matrix-bridge-secret': BRIDGE_SECRET }
          : {}),
      },
      body: JSON.stringify({ roomId, text }),
      signal: AbortSignal.timeout(10000),
    })
    if (!res.ok) {
      console.error(
        `[platform-api] sendViaPlatform 平台返回 ${res.status} ${res.statusText}`
      )
      return null
    }
    return (await res.json()) as { ok: boolean; eventId?: string }
  } catch (e) {
    console.error(
      '[platform-api] sendViaPlatform 失败:',
      (e as Error).message
    )
    return null
  }
}

export { PLATFORM_URL, BRIDGE_SECRET }
