import { NextRequest, NextResponse } from 'next/server'
import { requireAgentAccess } from '@/lib/agent-access'
import { requireSession } from '@/lib/session-guard'
import { getAgentCardByWellKnown, publishAgentCard } from '@/lib/protocol-stack/agent-card'
import { parseAgentCardData } from '@/lib/protocol-stack/types'
import { readJsonBody } from '@/lib/json-body'

const MAX_BODY_BYTES = 64 * 1024

export const dynamic = 'force-dynamic'

// GET /.well-known/agent.json - public endpoint for Agent Card
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const card = await getAgentCardByWellKnown(id)
  if (!card) return NextResponse.json({ error: 'Agent not found' }, { status: 404 })
  return NextResponse.json({
    name: card.name,
    description: card.description,
    version: card.version,
    url: card.url,
    skills: card.skills,
    capabilities: card.capabilities,
    authentication: { type: card.authType },
  })
}

// POST - publish/update Agent Card (requires auth)
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentAccess(id, session)) return NextResponse.json({ error: '未找到' }, { status: 404 })
  const parsed = await readJsonBody(req, MAX_BODY_BYTES)
  if (!parsed.ok) return parsed.response
  const body = parsed.body
  const data = parseAgentCardData(body)
  if (!data) return NextResponse.json({ error: '参数非法' }, { status: 400 })
  await publishAgentCard(id, data)
  return NextResponse.json({ published: true })
}
