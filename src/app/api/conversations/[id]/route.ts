import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const conversation = await db.conversation.findUnique({
    where: { id },
    include: { agent: true, messages: { orderBy: { createdAt: 'asc' } } },
  })
  if (!conversation) return NextResponse.json({ error: '未找到' }, { status: 404 })
  return NextResponse.json({ conversation })
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  await db.conversation.delete({ where: { id } })
  return NextResponse.json({ ok: true })
}
