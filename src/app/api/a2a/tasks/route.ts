import { NextRequest, NextResponse } from 'next/server'
import { createA2AServer } from '@/lib/a2a/server'
import type { A2AMessage } from '@/lib/a2a/types'
import { authorizeA2ARequest } from '@/lib/a2a/auth'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  try {
    const agentId = req.nextUrl.searchParams.get('agentId') || 'default'
    const authorization = await authorizeA2ARequest(req, agentId)
    if (!authorization.ok) return authorization.response

    const body = await req.json()
    const jsonRpcId = body.id || `req_${Date.now()}`
    const rpcParams = body.method ? body : { params: body }
    const taskData = (body.result !== undefined ? rpcParams : body) as Record<string, unknown>

    const messageData = (taskData.params
      ? (taskData.params as Record<string, unknown>).message
      : taskData.message || taskData) as Record<string, unknown>

    const message: A2AMessage = {
      messageId: (messageData.messageId as string) || `msg_${Date.now()}`,
      role: (messageData.role as 'user' | 'agent') || 'user',
      parts: (messageData.parts as A2AMessage['parts']) || [{ type: 'text', text: (messageData.text as string) || '' }],
    }

    const baseUrl = `${req.nextUrl.protocol}//${req.nextUrl.host}`
    const server = createA2AServer(baseUrl, agentId)

    const status = await server.handleTaskSend({
      id: (body.id as string) || (taskData.id as string),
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
    return NextResponse.json(
      { jsonrpc: '2.0', error: { code: -32000, message: (e as Error).message } },
      { status: 500 }
    )
  }
}
