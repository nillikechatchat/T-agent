import { NextRequest, NextResponse } from 'next/server'
import { localRuntime, type DreamType } from '@/lib/local-runtime'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

// 列出做梦记录
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const dreams = await localRuntime.dream.list(id)
  return NextResponse.json({ dreams })
}

// 触发做梦
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = await req.json().catch(() => ({}))
  const type = (body.type || 'consolidation') as DreamType
  const model = body.model || 'glm-4.6'

  try {
    const result = await localRuntime.dream.dream(id, { type, model })
    return NextResponse.json(result, { status: 201 })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
