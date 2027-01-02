import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { getKnowledge, updateKnowledge, deleteKnowledge } from '@/lib/knowledge'
import { requireAgentAccess } from '@/lib/agent-access'
import { logger } from '@/lib/logger'
import { readJsonBody } from '@/lib/json-body'

const MAX_BODY_BYTES = 64 * 1024

export const dynamic = 'force-dynamic'

// ====================================================
// GET /api/knowledge/[id]
// 获取单条知识库详情
// ====================================================
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  // 鉴权
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params

  try {
    const item = await getKnowledge(id)
    if (!item) {
      return NextResponse.json({ error: '未找到该知识库条目' }, { status: 404 })
    }

    // admin 可查任何条目，普通用户只能查自己创建的或系统默认的（createdBy 为空字符串）
    if (session.role !== 'admin' && item.createdBy !== session.userId && item.createdBy !== '') {
      return NextResponse.json({ error: '无权查看' }, { status: 403 })
    }

    return NextResponse.json({ item })
  } catch (e) {
    logger.error('获取知识库详情失败', { userId: session.userId, knowledgeId: id, error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '获取详情失败' }, { status: 500 })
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
  const { id } = await params

  try {
    const parsed = await readJsonBody<Record<string, unknown>>(req, MAX_BODY_BYTES)
    if (!parsed.ok) return parsed.response
    const body = parsed.body

    // 检查条目是否存在
    const existing = await getKnowledge(id)
    if (!existing) {
      return NextResponse.json({ error: '未找到该知识库条目' }, { status: 404 })
    }

    // 系统知识对所有用户只读，仅管理员或创建者可修改。
    if (session.role !== 'admin' && existing.createdBy !== session.userId) {
      return NextResponse.json({ error: '无权操作' }, { status: 403 })
    }
    if (body.agentId !== undefined && body.agentId &&
        !await requireAgentAccess(String(body.agentId), session)) {
      return NextResponse.json({ error: '无权绑定该智能体' }, { status: 403 })
    }
    // 只允许可控字段；createdBy / id / 统计字段不允许从请求体写入
    const allowedFields = [
      'title', 'description', 'category', 'tags', 'source', 'sourceUrl', 'status', 'agentId', 'content',
    ] as const
    const updateInput: Record<string, unknown> = {}
    for (const field of allowedFields) {
      if (body[field] === undefined) continue
      const value = body[field]
      if (value === null) {
        if (field === 'agentId' || field === 'sourceUrl') {
          updateInput[field] = null
          continue
        }
        return NextResponse.json({ error: `${field} 不能为空` }, { status: 400 })
      }
      if (field === 'title' || field === 'description' || field === 'category' ||
          field === 'source' || field === 'sourceUrl' || field === 'status' || field === 'content') {
        if (typeof value !== 'string') {
          return NextResponse.json({ error: `${field} 必须是字符串` }, { status: 400 })
        }
      }
      if (field === 'tags') {
        if (typeof value !== 'string' && !Array.isArray(value)) {
          return NextResponse.json({ error: 'tags 必须是字符串或数组' }, { status: 400 })
        }
      }
      if (field === 'agentId' && typeof value !== 'string') {
        return NextResponse.json({ error: 'agentId 必须是字符串' }, { status: 400 })
      }
      if (field === 'status' && !['active', 'archived'].includes(String(value))) {
        return NextResponse.json({ error: 'status 非法' }, { status: 400 })
      }
      updateInput[field] = value
    }

    const item = await updateKnowledge(id, updateInput)
    return NextResponse.json({ item })
  } catch (e) {
    logger.error('更新知识库条目失败', { userId: session.userId, knowledgeId: id, error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '更新失败' }, { status: 500 })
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
  const { id } = await params

  try {
    // 检查条目是否存在
    const existing = await getKnowledge(id)
    if (!existing) {
      return NextResponse.json({ error: '未找到该知识库条目' }, { status: 404 })
    }

    // 系统知识对所有用户只读，仅管理员或创建者可删除。
    if (session.role !== 'admin' && existing.createdBy !== session.userId) {
      return NextResponse.json({ error: '无权操作' }, { status: 403 })
    }

    await deleteKnowledge(id)
    return NextResponse.json({ ok: true })
  } catch (e) {
    logger.error('删除知识库条目失败', { userId: session.userId, knowledgeId: id, error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '删除失败' }, { status: 500 })
  }
}
