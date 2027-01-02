import { NextRequest, NextResponse } from 'next/server'
import { createA2AServer } from '@/lib/a2a/server'
import type { A2AMessage } from '@/lib/a2a/types'
import { authorizeA2ARequest } from '@/lib/a2a/auth'
import { logger } from '@/lib/logger'
import { normalizeA2AAgentId } from '@/lib/a2a-request-input'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  const agentId = normalizeA2AAgentId(req.nextUrl.searchParams.get('agentId'))
  try {
    const authorization = await authorizeA2ARequest(req, agentId)
    if (!authorization.ok) return authorization.response

    const body = await req.json().catch(() => null) as Record<string, unknown> | null
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json(
        { jsonrpc: '2.0', error: { code: -32600, message: '无效的请求体' } },
        { status: 400 },
      )
    }
    const jsonRpcId = body.id || `req_${Date.now()}`
    const rpcParams = body.method ? body : { params: body }
    const taskData = (body.result !== undefined ? rpcParams : body) as Record<string, unknown>

    const messageData = (taskData.params
      ? (taskData.params as Record<string, unknown>).message
      : taskData.message || taskData) as Record<string, unknown>

    const message: A2AMessage = {
      messageId: typeof messageData.messageId === 'string' && messageData.messageId
        ? messageData.messageId
        : `msg_${Date.now()}`,
      role: messageData.role === 'agent' ? 'agent' : 'user',
      parts: Array.isArray(messageData.parts)
        ? (messageData.parts as A2AMessage['parts'])
        : [{ type: 'text', text: typeof messageData.text === 'string' ? messageData.text : '' }],
    }

    const baseUrl = `${req.nextUrl.protocol}//${req.nextUrl.host}`
    const server = createA2AServer(baseUrl, agentId)

    const status = await server.handleTaskSend({
      id: typeof body.id === 'string' ? body.id : typeof taskData.id === 'string' ? taskData.id : undefined,
      message,
    })

    return NextResponse.json({
      jsonrpc: '2.0',
      id: jsonRpcId,
      result: {
        id: status.taskId,
        state: status.state,
        timestamp: status.timestamp,
      },
    })
  } catch (e) {
    logger.error('A2A 任务提交失败', { agentId, error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json(
      { jsonrpc: '2.0', error: { code: -32000, message: '任务处理失败，请稍后重试' } },
      { status: 500 }
    )
  }
}
