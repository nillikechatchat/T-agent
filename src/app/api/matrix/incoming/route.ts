import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { hermesChat, HERMES_SYSTEM_PROMPT } from '@/lib/hermes'
import { callBridge } from '@/lib/matrix-proxy'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

// ====================================================
// POST /api/matrix/incoming — Bridge 回调入口
// ====================================================
// 当 matrix-bridge mini-service 收到外部 Matrix 消息时，
// 会 POST 到这里，平台后端负责：
//   1. 通过 matrixRoomId 关联 GroupConversation（或回退到默认 agent）
//   2. 调用 hermesChat 生成回复
//   3. 通过 bridge /api/matrix/send 把回复发回 Matrix 房间
//
// 鉴权策略（满足任一即可）：
//   1. 共享密钥：请求头 `x-matrix-bridge-secret` === 环境变量 MATRIX_INCOMING_SECRET
//   2. 来源 IP 是本机（127.0.0.1 / ::1 / ::ffff:127.0.0.1）—— bridge 与平台同机部署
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

/** 解析 GroupConversation.agentIds JSON 字符串 */
function parseAgentIds(raw: string): string[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed)) {
      return parsed.filter((x) => typeof x === 'string' && x.length > 0)
    }
  } catch {
    // ignore parse error
  }
  return []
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

  // 3. 记录日志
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

  // 4. 实际处理：关联 agent → hermesChat → 回复到 Matrix
  const roomId = body.roomId
  const messageText = body.body

  if (!roomId || typeof roomId !== 'string' || !messageText) {
    // 缺少关键字段，仅记录日志后返回
    return NextResponse.json({ ok: true, skipped: 'missing roomId or body' })
  }

  try {
    await processIncomingMessage(body)
  } catch (e) {
    console.error('[matrix/incoming] 处理消息失败:', (e as Error).message)
    // 处理失败不影响 200 响应（bridge 不重试）
  }

  return NextResponse.json({ ok: true })
}

/**
 * 处理外部 Matrix 消息：
 * 1. 通过 matrixRoomId 关联 GroupConversation，取其第一个 agent
 * 2. 找不到则回退到第一个 active agent 作为默认
 * 3. 调用 hermesChat 生成回复
 * 4. 通过 bridge /api/matrix/send 发回 Matrix 房间
 */
async function processIncomingMessage(msg: {
  roomId: string
  body: string
  sender?: string
  senderDisplayName?: string | null
  roomAlias?: string | null
}): Promise<void> {
  const { roomId, body: messageText, sender, senderDisplayName } = msg

  // 4.1 关联 agent：优先通过 matrixRoomId 找 GroupConversation
  let agentId: string | undefined
  let agentName: string = 'T-agent'
  let agentModel: string = 'glm-4.6'
  let agentTemperature: number = 0.7
  let agentSystemPrompt: string = ''
  let conversationId: string | undefined

  const linkedConv = await db.groupConversation.findFirst({
    where: { matrixRoomId: roomId },
  })

  if (linkedConv) {
    conversationId = linkedConv.id
    const agentIds = parseAgentIds(linkedConv.agentIds)
    if (agentIds.length > 0) {
      const agent = await db.agent.findFirst({
        where: { id: { in: agentIds }, status: 'active' },
      })
      if (agent) {
        agentId = agent.id
        agentName = agent.name
        agentModel = agent.model || 'glm-4.6'
        agentTemperature = agent.temperature
        agentSystemPrompt = agent.systemPrompt
      }
    }
  }

  // 4.2 回退：取第一个 active agent 作为默认
  if (!agentId) {
    const defaultAgent = await db.agent.findFirst({
      where: { status: 'active' },
      orderBy: { createdAt: 'asc' },
    })
    if (defaultAgent) {
      agentId = defaultAgent.id
      agentName = defaultAgent.name
      agentModel = defaultAgent.model || 'glm-4.6'
      agentTemperature = defaultAgent.temperature
      agentSystemPrompt = defaultAgent.systemPrompt
    }
  }

  // 4.3 构建 LLM 消息
  const senderLabel = senderDisplayName || sender || '外部用户'
  const matrixSystemPrompt =
    (agentSystemPrompt || HERMES_SYSTEM_PROMPT) +
    `\n\n## 当前场景\n你正在通过 Matrix 协议与外部用户对话。发送者：${senderLabel}（Matrix ID: ${sender || 'unknown'}）。\n请简洁专业地回复，使用 Markdown 排版。`

  const llmMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
    { role: 'system', content: matrixSystemPrompt },
    { role: 'user', content: messageText },
  ]

  // 4.4 调用 hermesChat 生成回复
  let reply: string
  try {
    const result = await hermesChat(llmMessages, {
      model: agentModel,
      temperature: agentTemperature,
      agentId,
      conversationId,
    })
    reply = result.reply
    console.log(
      `[matrix/incoming] ${agentName} 生成回复（${reply.length} 字符）→ 房间 ${roomId}`
    )
  } catch (e) {
    console.error('[matrix/incoming] hermesChat 调用失败:', (e as Error).message)
    reply = `⚠️ 抱歉，处理消息时出错：${(e as Error).message}`
  }

  // 4.5 通过 bridge 发回 Matrix 房间
  try {
    await callBridge<{ ok: boolean; eventId: string }>('/api/matrix/send', {
      method: 'POST',
      body: { roomId, text: reply },
    })
    console.log(`[matrix/incoming] 回复已发送到 Matrix 房间 ${roomId}`)
  } catch (e) {
    console.error(
      '[matrix/incoming] 发送回复到 Matrix 失败:',
      (e as Error).message
    )
  }
}
