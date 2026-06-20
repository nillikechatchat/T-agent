import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const agentId = req.nextUrl.searchParams.get('agentId')
  const status = req.nextUrl.searchParams.get('status')
  const tasks = await db.task.findMany({
    where: {
      ...(agentId ? { agentId } : {}),
      ...(status ? { status } : {}),
    },
    orderBy: { createdAt: 'desc' },
    include: { agent: true },
    take: 100,
  })
  return NextResponse.json({ tasks })
}

export async function POST(req: NextRequest) {
  const body = await req.json()
  const { agentId, title, description, priority, dueDate } = body
  if (!agentId || !title) return NextResponse.json({ error: 'agentId 和 title 必填' }, { status: 400 })
  const task = await db.task.create({
    data: {
      agentId,
      title,
      description: description || '',
      priority: priority || 'medium',
      status: 'pending',
      progress: 0,
      dueDate: dueDate ? new Date(dueDate) : null,
    },
  })
  return NextResponse.json({ task })
}
