import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'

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

  // admin 可查任何会话，普通用户只能查自己创建的或系统默认的（createdBy 为空字符串）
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
