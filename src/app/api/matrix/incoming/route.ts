import { NextRequest, NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

// ====================================================
// POST /api/matrix/incoming — Bridge 回调入口
// ====================================================
// 当 matrix-bridge mini-service 收到外部 Matrix 消息时，
// 会 POST 到这里，平台后端负责落库 + 触发 Hermes 生成回复。
//
// 鉴权策略（满足任一即可）：
//   1. 共享密钥：请求头 `x-matrix-bridge-secret` === 环境变量 MATRIX_INCOMING_SECRET
//   2. 来源 IP 是本机（127.0.0.1 / ::1 / ::ffff:127.0.0.1）—— bridge 与平台同机部署
//
// 当前实现：仅记录日志（T-10 会在此触发 Hermes 生成回复并写平台 DB）
// ====================================================

/** 判断请求来源 IP 是否为 localhost */
function isLocalhost(req: NextRequest): boolean {
  // 优先信任 X-Forwarded-For（Caddy 转发场景），但仅当其值为 localhost 时通过
  const xff = req.headers.get('x-forwarded-for')
  if (xff) {
    const first = xff.split(',')[0].trim()
    if (first === '127.0.0.1' || first === '::1' || first === '::ffff:127.0.0.1') {
      return true
    }
  }
  // Next.js Request 没有 .ip 字段（运行时不一定填充），用连接信息兜底
  // 在 Node.js runtime 下，next/server 提供了 req.ip（开发模式可能为 undefined）
  const ip = (req as unknown as { ip?: string }).ip
  if (ip) {
    return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1'
  }
  // 无 IP 信息时拒绝（安全失败）
  return false
}

/** 校验共享密钥 header */
function hasValidSecret(req: NextRequest): boolean {
  const expected = process.env.MATRIX_INCOMING_SECRET
  if (!expected) return false
  const provided = req.headers.get('x-matrix-bridge-secret')
  if (!provided) return false
  // 简单比较（共享密钥场景，常量时间比较意义不大，但避免抛错）
  return provided === expected
}

export async function POST(req: NextRequest) {
  // 1. 鉴权
  if (!hasValidSecret(req) && !isLocalhost(req)) {
    console.warn(
      '[matrix/incoming] 拒绝未授权请求:',
      req.headers.get('x-forwarded-for') || 'unknown-ip'
    )
    return NextResponse.json(
      { error: '未授权的 incoming 请求' },
      { status: 403 }
    )
  }

  // 2. 解析请求体
  let body: {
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
  }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: '请求体格式错误' }, { status: 400 })
  }

  // 3. 记录日志（T-10 将在此处触发 Hermes 生成回复）
  //    未来扩展：根据 roomId 找对应 Conversation/GroupConversation → 落库 → 调 Hermes → 通过 bridge 发回 Matrix
  console.log('[matrix/incoming] 收到外部 Matrix 消息:', {
    bridgeEventId: body.bridgeEventId,
    eventId: body.eventId,
    roomId: body.roomId,
    roomAlias: body.roomAlias,
    sender: body.sender,
    senderDisplayName: body.senderDisplayName,
    msgtype: body.msgtype,
    originServerTs: body.originServerTs,
    fromExternal: body.fromExternal,
    bodyPreview:
      typeof body.body === 'string' ? body.body.slice(0, 200) : body.body,
  })

  // 4. 返回确认（bridge 不重试，失败仅 log）
  return NextResponse.json({ ok: true })
}
