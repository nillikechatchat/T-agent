import { NextRequest, NextResponse } from 'next/server'
import { designAgent, DOMAIN_SUGGESTIONS, SCENARIO_SUGGESTIONS, type AgentFactoryInput } from '@/lib/agent-factory'
import { requireSession } from '@/lib/session-guard'
import { enforceUsageQuota } from '@/lib/quota-response'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const session = await requireSession(request)
  if (!session.ok) return session.response
  return NextResponse.json({ domains: DOMAIN_SUGGESTIONS, scenarios: SCENARIO_SUGGESTIONS })
}

export async function POST(request: NextRequest) {
  const session = await requireSession(request)
  if (!session.ok) return session.response

  try {
    const quotaGate = await enforceUsageQuota(session)
    if (!quotaGate.ok) return quotaGate.response
    const body = await request.json() as Partial<AgentFactoryInput>
    const idea = body.idea?.trim() || ''
    if (!idea) return NextResponse.json({ error: 'idea 字段必填' }, { status: 400 })
    if (idea.length > 500) return NextResponse.json({ error: '想法描述限 500 字以内' }, { status: 400 })

    return NextResponse.json(await designAgent({
      idea,
      domain: body.domain?.trim() || undefined,
      scenario: body.scenario?.trim() || undefined,
      language: body.language === 'en' ? 'en' : 'zh',
    }))
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 })
  }
}
