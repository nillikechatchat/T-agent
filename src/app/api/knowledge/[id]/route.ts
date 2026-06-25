import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { getKnowledge, updateKnowledge, deleteKnowledge } from '@/lib/knowledge'

export const dynamic = 'force-dynamic'

// ====================================================
// GET /api/knowledge/[id]
// 获取单条知识库详情
// ====================================================
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  // 鉴权
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const { id } = await params
    const item = await getKnowledge(id)
    if (!item) {
      return NextResponse.json({ error: '未找到该知识库条目' }, { status: 404 })
    }
    return NextResponse.json({ item })
  } catch (e) {
    return NextResponse.json(
      { error: '获取详情失败', detail: (e as Error).message },
      { status: 500 }
    )
  }
}

// ====================================================
// PATCH /api/knowledge/[id]
// 更新知识库条目
// ====================================================
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  // 鉴权
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const { id } = await params
    const body = await req.json()

    // 检查条目是否存在
    const existing = await getKnowledge(id)
    if (!existing) {
      return NextResponse.json({ error: '未找到该知识库条目' }, { status: 404 })
    }

    const item = await updateKnowledge(id, body)
    return NextResponse.json({ item })
  } catch (e) {
    return NextResponse.json(
      { error: '更新失败', detail: (e as Error).message },
      { status: 500 }
    )
  }
}

// ====================================================
// DELETE /api/knowledge/[id]
// 删除知识库条目
// ====================================================
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  // 鉴权
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const { id } = await params
    // 检查条目是否存在
    const existing = await getKnowledge(id)
    if (!existing) {
      return NextResponse.json({ error: '未找到该知识库条目' }, { status: 404 })
    }

    await deleteKnowledge(id)
    return NextResponse.json({ ok: true })
  } catch (e) {
    return NextResponse.json(
      { error: '删除失败', detail: (e as Error).message },
      { status: 500 }
    )
  }
}
