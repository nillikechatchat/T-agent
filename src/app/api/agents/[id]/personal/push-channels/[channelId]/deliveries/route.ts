import { NextRequest, NextResponse } from 'next/server'
import { requireAgentAccess, requireAgentWriteAccess } from '@/lib/agent-access'
import {
  listChannelPushDeliveries,
  resolveAgentPushOwner,
  retryPersonalPushDelivery,
} from '@/lib/personal-push'
import { requireSession } from '@/lib/session-guard'
import { parseBoundedInt } from '@/lib/query-filter-input'
import { readPersonalJsonBody } from '@/lib/personal-json-body'

export const dynamic = 'force-dynamic'

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; channelId: string }> }
) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id, channelId } = await params
  if (!await requireAgentAccess(id, session)) {
    return NextResponse.json({ error: '未找到' }, { status: 404 })
  }
  const ownerId = await resolveAgentPushOwner(id)
  if (!ownerId) return NextResponse.json({ deliveries: [] })
  const search = req.nextUrl.searchParams
  const limit = parseBoundedInt(search.get('limit'), 20, 1, 100)
  const deliveries = await listChannelPushDeliveries(ownerId, channelId, {
    event: search.get('event') || undefined,
    limit,
  })
  return NextResponse.json({ deliveries })
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; channelId: string }> }
) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id, channelId } = await params
  if (!await requireAgentWriteAccess(id, session)) {
    return NextResponse.json({ error: '无权操作该智能体' }, { status: 403 })
  }
  const ownerId = await resolveAgentPushOwner(id)
  if (!ownerId) return NextResponse.json({ error: '未找到' }, { status: 404 })
  const parsed = await readPersonalJsonBody(req)
  if (!parsed.ok) return parsed.response
  const body = parsed.body as Record<string, unknown>
  const deliveryId = typeof body.deliveryId === 'string' ? body.deliveryId.trim() : ''
  if (!deliveryId) return NextResponse.json({ error: 'deliveryId 必填' }, { status: 400 })
  const result = await retryPersonalPushDelivery(ownerId, channelId, deliveryId)
  if (result.ok) {
    return NextResponse.json({
      delivered: result.delivered,
      ...(result.error ? { error: result.error } : {}),
    })
  }
  if (result.reason === 'not_found') {
    return NextResponse.json({ error: '投递记录不存在' }, { status: 404 })
  }
  if (result.reason === 'already_delivered') {
    return NextResponse.json({ error: '该投递已成功送达，无需重发' }, { status: 409 })
  }
  if (result.reason === 'disabled') {
    return NextResponse.json({ error: '通道已暂停，请先启用后再重发' }, { status: 409 })
  }
  return NextResponse.json({ error: '投递内容已过期，无法重发' }, { status: 409 })
}
