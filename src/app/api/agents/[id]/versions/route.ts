import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

// 列出某智能体的所有版本快照
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const versions = await db.agentVersion.findMany({
    where: { agentId: id },
    orderBy: { version: 'desc' },
    select: {
      id: true,
      version: true,
      name: true,
      description: true,
      model: true,
      temperature: true,
      capabilities: true,
      tags: true,
      note: true,
      createdAt: true,
    },
  })
  return NextResponse.json({ versions })
}
