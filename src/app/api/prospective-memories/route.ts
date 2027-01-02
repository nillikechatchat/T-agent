import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { requireAgentAccess } from '@/lib/agent-access'
import {
  registerIntention,
  cancelIntention,
  fireIntention,
} from '@/lib/prospective-memory'
import { readJsonBody } from '@/lib/json-body'

const MAX_BODY_BYTES = 64 * 1024

export const dynamic = 'force-dynamic'

// GET /api/prospective-memories?agentId=&status=
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const agentId = req.nextUrl.searchParams.get('agentId')
  const status = req.nextUrl.searchParams.get('status')

  const createdByFilter = session.role === 'admin'
    ? {}
    : { OR: [{ createdBy: session.userId }, { createdBy: '' }] }

  const items = await db.prospectiveMemory.findMany({
    where: {
      ...(agentId ? { agentId } : {}),
      ...(status ? { status } : {}),
      ...createdByFilter,
    },
    orderBy: { createdAt: 'desc' },
    take: 100,
  })
  return NextResponse.json({ items })
}

// POST /api/prospective-memories — 登记延迟意图
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const parsed = await readJsonBody(req, MAX_BODY_BYTES)
  if (!parsed.ok) return parsed.response
  const body = parsed.body
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: '请求体格式错误' }, { status: 400 })
  }
  if (typeof body.agentId !== 'string' || !body.agentId.trim() ||
      typeof body.intention !== 'string' || !body.intention.trim()) {
    return NextResponse.json({ error: 'agentId 与 intention 为必填' }, { status: 400 })
  }
  const rawTriggerType = body.triggerType ?? 'time'
  if (typeof rawTriggerType !== 'string' || !['time', 'context', 'manual'].includes(rawTriggerType)) {
    return NextResponse.json({ error: 'triggerType 非法' }, { status: 400 })
  }
  const triggerType = rawTriggerType as 'time' | 'context' | 'manual'
  let triggerAt: Date | undefined
  if (body.triggerAt !== undefined && body.triggerAt !== null && body.triggerAt !== '') {
    if (typeof body.triggerAt !== 'string') {
      return NextResponse.json({ error: 'triggerAt 必须是 ISO 时间字符串' }, { status: 400 })
    }
    const parsed = new Date(body.triggerAt)
    if (Number.isNaN(parsed.getTime())) {
      return NextResponse.json({ error: 'triggerAt 不是有效时间' }, { status: 400 })
    }
    triggerAt = parsed
  }
  const source = body.source ?? 'manual'
  if (typeof source !== 'string' || source.length > 64) {
    return NextResponse.json({ error: 'source 必须是长度不超过 64 的字符串' }, { status: 400 })
  }
  try {
    if (!await requireAgentAccess(String(body.agentId), session)) {
      return NextResponse.json({ error: '无权使用该智能体' }, { status: 403 })
    }
    const record = await registerIntention({
      agentId: body.agentId.trim(),
      intention: body.intention.trim(),
      conversationId: typeof body.conversationId === 'string' ? body.conversationId : undefined,
      triggerType,
      triggerAt,
      contextTags: Array.isArray(body.contextTags) ? body.contextTags.map(String) : undefined,
      importance: typeof body.importance === 'number' ? body.importance : undefined,
      source,
      createdBy: session.userId,
    })
    return NextResponse.json(record, { status: 201 })
  } catch (e) {
    const message = e instanceof Error ? e.message : ''
    const safeMessage = /^(内容|标题|触发|上下文|重要|时间|标签)/.test(message)
      ? message
      : '创建前瞻记忆失败，请检查输入'
    return NextResponse.json({ error: safeMessage }, { status: 400 })
  }
}

// PATCH /api/prospective-memories — { id, action: 'cancel' | 'fire' }
export async function PATCH(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const parsed = await readJsonBody(req, MAX_BODY_BYTES)
  if (!parsed.ok) return parsed.response
  const body = parsed.body
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      typeof body.id !== 'string' || !body.id.trim() ||
      typeof body.action !== 'string' || !['cancel', 'fire'].includes(body.action)) {
    return NextResponse.json({ error: 'id 与 action（cancel/fire）为必填' }, { status: 400 })
  }
  const record = await db.prospectiveMemory.findUnique({ where: { id: body.id } })
  if (!record) return NextResponse.json({ error: '意图不存在' }, { status: 404 })
  if (session.role !== 'admin' && record.createdBy !== session.userId) {
    return NextResponse.json({ error: '无权限操作该意图' }, { status: 403 })
  }
  if (!await requireAgentAccess(record.agentId, session)) {
    return NextResponse.json({ error: '无权操作该智能体的意图' }, { status: 403 })
  }

  if (body.action === 'cancel') {
    await cancelIntention(body.id)
    return NextResponse.json({ success: true })
  }
  const result = await fireIntention(body.id, { respectQuietHours: false })
  return NextResponse.json(result, { status: result.success ? 200 : 400 })
}
