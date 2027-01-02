import { NextRequest, NextResponse } from 'next/server'
import { createA2AServer } from '@/lib/a2a/server'
import type { A2AMessage } from '@/lib/a2a/types'
import { authorizeA2ARequest } from '@/lib/a2a/auth'
import { logger } from '@/lib/logger'
import { normalizeA2AAgentId } from '@/lib/a2a-request-input'
import { MAX_A2A_JSON_BODY_BYTES, parseA2ATaskText } from '@/lib/a2a-task-input'
import { readJsonBody } from '@/lib/json-body'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  const agentId = normalizeA2AAgentId(req.nextUrl.searchParams.get('agentId'))
  try {
    const authorization = await authorizeA2ARequest(req, agentId)
    if (!authorization.ok) return authorization.response

    const parsed = await readJsonBody<Record<string, unknown>>(req, MAX_A2A_JSON_BODY_BYTES)
    if (!parsed.ok) {
      return NextResponse.json(
        { jsonrpc: '2.0', error: { code: -32600, message: '无效的请求体' } },
        { status: 400 },
      )
    }
    const body = parsed.body
    const taskInput = parseA2ATaskText(body)
    if (!taskInput.ok) {
      return NextResponse.json(
        { jsonrpc: '2.0', error: { code: -32600, message: taskInput.error } },
        { status: 400 },
      )
    }
    const jsonRpcId = body.id || `req_${Date.now()}`
    const message: A2AMessage = {
      messageId: taskInput.value.messageId,
      role: taskInput.value.role,
      parts: [{ type: 'text', text: taskInput.value.text }],
    }

    const baseUrl = `${req.nextUrl.protocol}//${req.nextUrl.host}`
    const server = createA2AServer(baseUrl, agentId)

    const status = await server.handleTaskSend({
      id: typeof body.id === 'string' ? body.id : undefined,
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
