import { NextRequest, NextResponse } from 'next/server'
import { requireAgentAccess, requireAgentWriteAccess } from '@/lib/agent-access'
import { db } from '@/lib/db'
import {
  loadTriageRules,
  normalizeTriageRules,
  TRIAGE_RULES_PREF_KEY,
} from '@/lib/personal-triage-rules'
import { requireSession } from '@/lib/session-guard'
import { readPersonalJsonBody } from '@/lib/personal-json-body'

export const dynamic = 'force-dynamic'

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentAccess(id, session)) {
    return NextResponse.json({ error: '未找到' }, { status: 404 })
  }
  return NextResponse.json({ config: await loadTriageRules(session.userId) })
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentWriteAccess(id, session)) {
    return NextResponse.json({ error: '无权操作该智能体' }, { status: 403 })
  }
  const parsed = await readPersonalJsonBody(req)
  if (!parsed.ok) return parsed.response
  const body = parsed.body as Record<string, unknown>
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: '请求体必须是 JSON 对象' }, { status: 400 })
  }
  const config = normalizeTriageRules(body)
  await db.userPreference.upsert({
    where: { userId_key: { userId: session.userId, key: TRIAGE_RULES_PREF_KEY } },
    create: {
      userId: session.userId,
      key: TRIAGE_RULES_PREF_KEY,
      value: JSON.stringify(config),
    },
    update: { value: JSON.stringify(config) },
  })
  return NextResponse.json({ config })
}
