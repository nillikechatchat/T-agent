import { NextRequest, NextResponse } from 'next/server'
import { createA2AServer } from '@/lib/a2a/server'
import { db } from '@/lib/db'
import { normalizeA2AAgentId } from '@/lib/a2a-request-input'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const agentId = normalizeA2AAgentId(req.nextUrl.searchParams.get('agentId'))
  const config = await db.a2AConfig.findUnique({ where: { agentId } })
  if (!config?.enabled) {
    return NextResponse.json({ error: 'A2A 服务未启用' }, { status: 404 })
  }
  const baseUrl = `${req.nextUrl.protocol}//${req.nextUrl.host}`

  const server = createA2AServer(baseUrl, agentId)
  const card = server.getAgentCard()

  return NextResponse.json(card, {
    headers: { 'Access-Control-Allow-Origin': '*' },
  })
}
