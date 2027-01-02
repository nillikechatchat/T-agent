import { NextRequest, NextResponse } from 'next/server'
import { requireAgentAccess, requireAgentWriteAccess } from '@/lib/agent-access'
import {
  createWebhookSecret,
  listWebhookBatches,
  listWebhookSecrets,
} from '@/lib/personal-webhooks'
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
  const [secrets, batches] = await Promise.all([
    listWebhookSecrets(id),
    listWebhookBatches(id),
  ])
  return NextResponse.json({ secrets, batches })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentWriteAccess(id, session)) {
    return NextResponse.json({ error: '无权操作该智能体' }, { status: 403 })
  }
  const parsed = await readPersonalJsonBody<{ label?: unknown }>(req)
  if (!parsed.ok) return parsed.response
  const body = parsed.body
  const label = typeof body.label === 'string' ? body.label : ''
  const created = await createWebhookSecret(id, label)
  return NextResponse.json({ secret: created }, { status: 201 })
}
