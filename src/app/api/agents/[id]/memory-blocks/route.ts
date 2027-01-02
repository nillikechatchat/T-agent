import { NextRequest, NextResponse } from 'next/server'
import {
  getMemoryBlocks,
  upsertMemoryBlock,
  deleteMemoryBlock,
  DEFAULT_MEMORY_BLOCK_LABELS,
} from '@/lib/memory-blocks'
import { requireSession } from '@/lib/session-guard'
import { requireAgentAccess, requireAgentWriteAccess } from '@/lib/agent-access'
import { readJsonBody } from '@/lib/json-body'

const MAX_BODY_BYTES = 64 * 1024

export const dynamic = 'force-dynamic'

// 列出常驻记忆块
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const { id } = await params
  if (!await requireAgentAccess(id, session)) {
    return NextResponse.json({ error: '未找到' }, { status: 404 })
  }
  const blocks = await getMemoryBlocks(id)
  return NextResponse.json({ blocks, defaultLabels: DEFAULT_MEMORY_BLOCK_LABELS })
}

// 创建或更新记忆块
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const { id } = await params
  if (!await requireAgentWriteAccess(id, session)) {
    return NextResponse.json({ error: '无权修改该智能体的记忆' }, { status: 403 })
  }
  const parsed = await readJsonBody<{
    label?: unknown
    content?: unknown
    pinned?: unknown
  }>(req, MAX_BODY_BYTES)
  if (!parsed.ok) return parsed.response
  const body = parsed.body
  if (typeof body.label !== 'string' || !body.label.trim()) {
    return NextResponse.json({ error: 'label 必填' }, { status: 400 })
  }
  try {
    const block = await upsertMemoryBlock({
      agentId: id,
      label: body.label,
      content: typeof body.content === 'string' ? body.content : '',
      pinned: typeof body.pinned === 'boolean' ? body.pinned : undefined,
      updatedBy: session.userId,
    })
    return NextResponse.json({ block })
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    const safeMessage = /^(内容|标题|记忆|类型|标签|置顶)/.test(message)
      ? message
      : '更新记忆块失败，请检查输入'
    return NextResponse.json({ error: safeMessage }, { status: 400 })
  }
}

// 删除记忆块
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const { id } = await params
  if (!await requireAgentWriteAccess(id, session)) {
    return NextResponse.json({ error: '无权修改该智能体的记忆' }, { status: 403 })
  }
  const label = new URL(req.url).searchParams.get('label') || ''
  if (!label) {
    return NextResponse.json({ error: '需要 label 参数' }, { status: 400 })
  }
  const deleted = await deleteMemoryBlock(id, label)
  return NextResponse.json({ ok: deleted })
}
