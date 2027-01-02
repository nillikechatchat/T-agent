import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { parseBoundedInt } from '@/lib/query-filter-input'
import { readJsonBody } from '@/lib/json-body'
import { listKnowledge, createKnowledge } from '@/lib/knowledge'
import { MAX_FILE_SIZE, MAX_FILE_SIZE_LABEL } from '@/lib/constants'
import { requireAgentAccess } from '@/lib/agent-access'
import { logger } from '@/lib/logger'

export const dynamic = 'force-dynamic'

// ====================================================
// GET /api/knowledge
// 列出知识库条目，支持 ?category=&search=&status= 查询参数
// ====================================================
export async function GET(req: NextRequest) {
  // 鉴权
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const { searchParams } = new URL(req.url)
    const category = searchParams.get('category') || undefined
    const search = searchParams.get('search') || undefined
    const status = searchParams.get('status') || undefined
    const page = parseBoundedInt(searchParams.get('page'), 1, 1, 10_000)
    const pageSize = parseBoundedInt(searchParams.get('pageSize'), 20, 1, 100)

    // admin 可见所有，普通用户只能看自己的 + 系统默认的（createdBy 为空字符串）
    const createdByFilter = session.role === 'admin'
      ? undefined
      : [{ createdBy: session.userId }, { createdBy: '' }]

    const { items, total, page: currentPage, pageSize: ps } = await listKnowledge({ category, search, status, page, pageSize, createdByFilter })
    return NextResponse.json({ items, total, page: currentPage, pageSize: ps })
  } catch (e) {
    logger.error('获取知识库列表失败', { userId: session.userId, error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '获取知识库列表失败' }, { status: 500 })
  }
}

// ====================================================
// POST /api/knowledge
// 创建知识库条目
// ====================================================
export async function POST(req: NextRequest) {
  // 鉴权
  const session = await requireSession(req)
  if (!session.ok) return session.response

  // 检查文件大小（请求体过大时提前拒绝，避免无谓解析）
  const contentLength = req.headers.get('content-length')
  if (contentLength && parseInt(contentLength) > MAX_FILE_SIZE) {
    return NextResponse.json(
      { error: `文件大小超过限制（最大 ${MAX_FILE_SIZE_LABEL}）` },
      { status: 413 },
    )
  }

  try {
    const parsed = await readJsonBody<any>(req)
    if (!parsed.ok) return parsed.response
    const body = parsed.body
    const { title, description, category, tags, content, source, sourceUrl, agentId } = body || {}

    // 参数校验
    if (!title || typeof title !== 'string' || !title.trim()) {
      return NextResponse.json({ error: 'title 必填' }, { status: 400 })
    }
    if (title.length > 200) {
      return NextResponse.json({ error: 'title 不能超过 200 字' }, { status: 400 })
    }
    if (content === undefined || content === null || typeof content !== 'string') {
      return NextResponse.json({ error: 'content 必填' }, { status: 400 })
    }
    if (content.length > 200_000) {
      return NextResponse.json({ error: 'content 不能超过 200000 字' }, { status: 400 })
    }
    for (const field of ['description', 'category', 'tags', 'source', 'sourceUrl'] as const) {
      const value = body[field]
      if (value !== undefined && value !== null && typeof value !== 'string') {
        return NextResponse.json({ error: `${field} 必须是字符串` }, { status: 400 })
      }
      if (typeof value === 'string' && value.length > 2000) {
        return NextResponse.json({ error: `${field} 过长` }, { status: 400 })
      }
    }
    if (agentId !== undefined && agentId !== null && agentId !== '' &&
      (typeof agentId !== 'string' || !await requireAgentAccess(agentId, session))) {
      return NextResponse.json({ error: '无权绑定该智能体' }, { status: 403 })
    }

    const item = await createKnowledge({
      title: title.trim(),
      description: description || '',
      category: category || 'general',
      tags: tags || '',
      content,
      source: source || 'manual',
      sourceUrl: sourceUrl || '',
      agentId: agentId || '',
      createdBy: session.userId,
    })
    return NextResponse.json({ item }, { status: 201 })
  } catch (e) {
    logger.error('创建知识库条目失败', { userId: session.userId, error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '创建知识库条目失败' }, { status: 500 })
  }
}
