import { NextRequest, NextResponse } from 'next/server'
import { requireAgentAccess, requireAgentWriteAccess } from '@/lib/agent-access'
import { createPersonalConnector, listPersonalConnectors } from '@/lib/personal-connectors'
import { requireSession } from '@/lib/session-guard'
import { readPersonalJsonBody } from '@/lib/personal-json-body'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentAccess(id, session)) return NextResponse.json({ error: '未找到' }, { status: 404 })
  return NextResponse.json({ connectors: await listPersonalConnectors(id) })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentWriteAccess(id, session)) {
    return NextResponse.json({ error: '无权操作该智能体' }, { status: 403 })
  }
  const parsed = await readPersonalJsonBody(req)
  if (!parsed.ok) return parsed.response
  const body = parsed.body as Record<string, unknown>
  if (typeof body.name !== 'string' || !body.name.trim()) {
    return NextResponse.json({ error: 'name 必填' }, { status: 400 })
  }
  if (typeof body.url !== 'string' || !body.url.trim()) {
    return NextResponse.json({ error: 'url 必填' }, { status: 400 })
  }
  try {
    const connector = await createPersonalConnector({
      agentId: id,
      name: body.name,
      url: body.url,
      type: body.type === 'email' ? 'email' : body.type === 'mcp' ? 'mcp' : 'ical',
      token: typeof body.token === 'string' ? body.token : '',
      refreshToken: typeof body.refreshToken === 'string' ? body.refreshToken : '',
      tokenEndpoint: typeof body.tokenEndpoint === 'string' ? body.tokenEndpoint : '',
      clientId: typeof body.clientId === 'string' ? body.clientId : '',
      clientSecret: typeof body.clientSecret === 'string' ? body.clientSecret : '',
      accessTokenExpiresIn: typeof body.accessTokenExpiresIn === 'number' ? body.accessTokenExpiresIn : 0,
      mcpTool: typeof body.mcpTool === 'string' ? body.mcpTool : '',
    })
    return NextResponse.json({ connector }, { status: 201 })
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    const safeMessage = /^(连接器|Callback|clientId|clientSecret|URL|地址)/.test(message)
      ? message
      : '创建连接器失败，请检查输入'
    return NextResponse.json({ error: safeMessage }, { status: 400 })
  }
}
