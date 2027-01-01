import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { readJsonBody } from '@/lib/json-body'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  // 鉴权
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const { id } = await params
  const conversation = await db.conversation.findUnique({
    where: { id },
    include: { agent: true, messages: { orderBy: { createdAt: 'asc' } } },
  })
  if (!conversation) return NextResponse.json({ error: '未找到' }, { status: 404 })

  // admin 可查任何会话；普通用户可查自己创建的或系统预置示例（createdBy 为空，只读、不能发消息）
  if (session.role !== 'admin' && conversation.createdBy !== session.userId && conversation.createdBy !== '') {
    return NextResponse.json({ error: '无权查看' }, { status: 403 })
  }

  return NextResponse.json({ conversation })
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  // 鉴权
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const { id } = await params

  // 校验所有权：admin 可删任何会话，普通用户只能删自己创建的
  const existing = await db.conversation.findUnique({ where: { id } })
  if (!existing) return NextResponse.json({ error: '未找到' }, { status: 404 })
  if (session.role !== 'admin' && existing.createdBy !== session.userId) {
    return NextResponse.json({ error: '无权操作' }, { status: 403 })
  }

  await db.conversation.delete({ where: { id } })
  return NextResponse.json({ ok: true })
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const { id } = await params
  const parsed = await readJsonBody<{ title?: unknown; pinned?: unknown }>(req)
  if (!parsed.ok) return parsed.response

  const updateData: { title?: string; pinned?: boolean } = {}
  if (parsed.body.title !== undefined) {
    const title =
      typeof parsed.body.title === 'string'
        ? parsed.body.title.replace(/\s+/g, ' ').trim()
        : ''
    if (!title) {
      return NextResponse.json({ error: '会话标题不能为空' }, { status: 400 })
    }
    if (title.length > 120) {
      return NextResponse.json({ error: '会话标题不能超过 120 个字符' }, { status: 400 })
    }
    updateData.title = title
  }
  if (parsed.body.pinned !== undefined) {
    if (typeof parsed.body.pinned !== 'boolean') {
      return NextResponse.json({ error: 'pinned 必须为布尔值' }, { status: 400 })
    }
    updateData.pinned = parsed.body.pinned
  }
  if (Object.keys(updateData).length === 0) {
    return NextResponse.json({ error: '没有可更新字段' }, { status: 400 })
  }

  const existing = await db.conversation.findUnique({
    where: { id },
    select: { id: true, createdBy: true },
  })
  if (!existing) return NextResponse.json({ error: '未找到' }, { status: 404 })
  if (session.role !== 'admin' && existing.createdBy !== session.userId) {
    return NextResponse.json({ error: '无权操作' }, { status: 403 })
  }

  const conversation = await db.conversation.update({
    where: { id },
    data: updateData,
    include: { agent: true, _count: { select: { messages: true } } },
  })
  return NextResponse.json({ conversation })
}
