import { NextRequest, NextResponse } from 'next/server'
import { requireAgentAccess, requireAgentWriteAccess } from '@/lib/agent-access'
import {
  getInboxPatrolPolicy,
  rollbackInboxPatrolPolicy,
  saveInboxPatrolPolicy,
} from '@/lib/personal-inbox-patrol'
import { requireSession } from '@/lib/session-guard'
import { readPersonalJsonBody } from '@/lib/personal-json-body'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentAccess(id, session)) {
    return NextResponse.json({ error: '未找到' }, { status: 404 })
  }
  const policy = await getInboxPatrolPolicy(id)
  return NextResponse.json({ policy })
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentWriteAccess(id, session)) {
    return NextResponse.json({ error: '无权操作该智能体' }, { status: 403 })
  }
  const parsed = await readPersonalJsonBody(req)
  if (!parsed.ok) return parsed.response
  const body = parsed.body as Record<string, unknown>
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: '请求体必须是 JSON 对象' }, { status: 400 })
  }
  const version = body.rollbackFromVersion
  if (version === undefined) {
    const policy = await saveInboxPatrolPolicy(id, body, { actor: 'manual' })
    return NextResponse.json({ policy })
  }
  if (typeof version !== 'number' || !Number.isFinite(version) || version < 1) {
    return NextResponse.json({ error: '策略版本无效' }, { status: 400 })
  }
  const policy = await rollbackInboxPatrolPolicy(id, version)
  if (!policy) return NextResponse.json({ error: '策略版本不存在' }, { status: 404 })
  return NextResponse.json({ policy })
}
