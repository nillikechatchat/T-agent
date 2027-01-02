import { NextRequest, NextResponse } from 'next/server'
import { createA2AServer } from '@/lib/a2a/server'
import { authorizeA2ARequest } from '@/lib/a2a/auth'
import { isSafeA2ATaskId, normalizeA2AAgentId } from '@/lib/a2a-request-input'

export const dynamic = 'force-dynamic'

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const agentId = normalizeA2AAgentId(req.nextUrl.searchParams.get('agentId'))
  if (!isSafeA2ATaskId(id)) {
    return NextResponse.json({ error: 'task not found' }, { status: 404 })
  }
  const authorization = await authorizeA2ARequest(req, agentId)
  if (!authorization.ok) return authorization.response
  const baseUrl = `${req.nextUrl.protocol}//${req.nextUrl.host}`
  const server = createA2AServer(baseUrl, agentId)

  const status = server.getTaskStatus(id)
  if (!status) {
    return NextResponse.json({ error: 'task not found' }, { status: 404 })
  }

  return NextResponse.json({
    id: status.taskId,
    state: status.state,
    status: status.state,
    timestamp: status.timestamp,
    message: status.message,
  })
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const agentId = normalizeA2AAgentId(req.nextUrl.searchParams.get('agentId'))
  if (!isSafeA2ATaskId(id)) {
    return NextResponse.json({ error: 'task not found' }, { status: 404 })
  }
  const authorization = await authorizeA2ARequest(req, agentId)
  if (!authorization.ok) return authorization.response
  const baseUrl = `${req.nextUrl.protocol}//${req.nextUrl.host}`
  const server = createA2AServer(baseUrl, agentId)

  const ok = server.cancelTask(id)
  if (!ok) {
    return NextResponse.json(
      { success: false, taskId: id, error: '任务正在执行，当前运行时无法安全中断' },
      { status: 409 },
    )
  }
  return NextResponse.json({ success: true, taskId: id })
}
