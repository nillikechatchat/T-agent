import { NextRequest, NextResponse } from 'next/server'
import { localRuntime } from '@/lib/local-runtime'

export const dynamic = 'force-dynamic'

// 运行时统计：记忆 + 做梦
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const stats = await localRuntime.getStats(id)
  return NextResponse.json({ stats })
}
