import { NextRequest, NextResponse } from 'next/server'
import { localRuntime, type MemoryType } from '@/lib/local-runtime'

export const dynamic = 'force-dynamic'

// 列出智能体的记忆
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const url = new URL(req.url)
  const type = url.searchParams.get('type') as MemoryType | null
  const limit = parseInt(url.searchParams.get('limit') || '50')
  const offset = parseInt(url.searchParams.get('offset') || '0')
  const query = url.searchParams.get('q')

  if (query) {
    const items = await localRuntime.memory.retrieve(id, query, { limit })
    return NextResponse.json({ memories: items, total: items.length })
  }

  const result = await localRuntime.memory.list(id, { limit, offset, type: type || undefined })
  return NextResponse.json(result)
}

// 创建记忆
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = await req.json()
  try {
    const memory = await localRuntime.memory.create({
      agentId: id,
      ...body,
    })
    return NextResponse.json({ memory }, { status: 201 })
  } catch (e) {
    // 防污染校验失败返回 400（而非 500）
    return NextResponse.json(
      { error: (e as Error).message },
      { status: 400 }
    )
  }
}

// 删除记忆（批量）
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const url = new URL(req.url)
  const memoryId = url.searchParams.get('memoryId')
  const clearAll = url.searchParams.get('clearAll')

  if (clearAll === 'true') {
    const count = await localRuntime.memory.clearAll(id)
    return NextResponse.json({ deleted: count })
  }

  if (memoryId) {
    await localRuntime.memory.delete(memoryId)
    return NextResponse.json({ ok: true })
  }

  return NextResponse.json({ error: '需要 memoryId 或 clearAll 参数' }, { status: 400 })
}
