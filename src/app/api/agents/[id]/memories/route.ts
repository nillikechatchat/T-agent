import { NextRequest, NextResponse } from 'next/server'
import { localRuntime, type MemoryType } from '@/lib/local-runtime'
import { requireSession } from '@/lib/session-guard'
import { requireAgentAccess } from '@/lib/agent-access'
import { db } from '@/lib/db'
import { readJsonBody } from '@/lib/json-body'
import { parseBoundedInt } from '@/lib/query-filter-input'

export const dynamic = 'force-dynamic'

// 列出智能体的记忆
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const { id } = await params
  if (!await requireAgentAccess(id, session)) return NextResponse.json({ error: '未找到' }, { status: 404 })
  const url = new URL(req.url)
  const type = url.searchParams.get('type') as MemoryType | null
  const limit = parseBoundedInt(url.searchParams.get('limit'), 50, 1, 200)
  const offset = parseBoundedInt(url.searchParams.get('offset'), 0, 0, 100_000)
  const query = (url.searchParams.get('q') || '').trim().slice(0, 500)

  if (query) {
    const items = await localRuntime.memory.retrieve(id, query, { limit })
    return NextResponse.json({ memories: items, total: items.length })
  }

  const result = await localRuntime.memory.list(id, { limit, offset, type: type || undefined })
  return NextResponse.json(result)
}

// 创建记忆
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const { id } = await params
  if (!await requireAgentAccess(id, session)) return NextResponse.json({ error: '未找到' }, { status: 404 })
  const parsed = await readJsonBody<any>(req)
  if (!parsed.ok) return parsed.response
  const body = parsed.body
  try {
    // pre_memory_write Hook：敏感信息过滤（密码/密钥等）
    try {
      const { runHooks } = await import('@/lib/agent-hooks')
      const hookResult = await runHooks('pre_memory_write', {
        agentId: id,
        agentName: '',
        agentType: '',
        memoryContent: body.content || '',
      })
      if (!hookResult.allowed) {
        return NextResponse.json(
          { error: hookResult.reason || '内容被安全策略拦截' },
          { status: 400 }
        )
      }
      // Hook 可能修改了 content（如敏感信息脱敏）
      if (hookResult.modifiedContent) {
        body.content = hookResult.modifiedContent
      }
    } catch (e) {
      // Hook 执行失败不阻塞主流程
      console.error('[memories API] pre_memory_write Hook 执行失败:', e)
    }

    const memory = await localRuntime.memory.create({
      agentId: id,
      ...body,
    })
    return NextResponse.json({ memory }, { status: 201 })
  } catch (e) {
    // 防污染校验失败返回 400（而非 500）
    const message = e instanceof Error ? e.message : ''
    const safeMessage = /^(内容|记忆|防污染|类型|标签|重要)/.test(message)
      ? message
      : '创建记忆失败，请检查输入'
    return NextResponse.json(
      { error: safeMessage },
      { status: 400 }
    )
  }
}

// 更新记忆
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const { id } = await params
  if (!await requireAgentAccess(id, session)) return NextResponse.json({ error: '未找到' }, { status: 404 })

  const url = new URL(req.url)
  const memoryId = url.searchParams.get('memoryId')
  if (!memoryId) return NextResponse.json({ error: 'memoryId 查询参数必填' }, { status: 400 })

  const parsed = await readJsonBody<any>(req)
  if (!parsed.ok) return parsed.response
  const body = parsed.body

  try {
    // pre_memory_write Hook：敏感信息过滤
    if (body.content) {
      try {
        const { runHooks } = await import('@/lib/agent-hooks')
        const hookResult = await runHooks('pre_memory_write', {
          agentId: id,
          agentName: '',
          agentType: '',
          memoryContent: body.content,
        })
        if (!hookResult.allowed) {
          return NextResponse.json({ error: hookResult.reason || '内容被安全策略拦截' }, { status: 400 })
        }
        if (hookResult.modifiedContent) body.content = hookResult.modifiedContent
      } catch {}
    }

    const updated = await db.memory.updateMany({
      where: { id: memoryId, agentId: id },
      data: {
        ...(body.content !== undefined ? { content: body.content } : {}),
        ...(body.summary !== undefined ? { summary: body.summary } : {}),
        ...(body.importance !== undefined ? { importance: body.importance } : {}),
        ...(body.tags !== undefined ? { tags: body.tags } : {}),
        ...(body.category !== undefined ? { category: body.category } : {}),
        ...(body.type !== undefined ? { type: body.type } : {}),
      },
    })
    if (updated.count === 0) return NextResponse.json({ error: '记忆不存在' }, { status: 404 })
    return NextResponse.json({ ok: true })
  } catch (e) {
    const message = e instanceof Error ? e.message : ''
    const safeMessage = /^(内容|记忆|防污染|类型|标签|重要)/.test(message)
      ? message
      : '更新记忆失败，请检查输入'
    return NextResponse.json({ error: safeMessage }, { status: 400 })
  }
}

// 删除记忆（批量）
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const { id } = await params
  if (!await requireAgentAccess(id, session)) return NextResponse.json({ error: '未找到' }, { status: 404 })
  const url = new URL(req.url)
  const memoryId = url.searchParams.get('memoryId')
  const clearAll = url.searchParams.get('clearAll')

  if (clearAll === 'true') {
    const count = await localRuntime.memory.clearAll(id)
    return NextResponse.json({ deleted: count })
  }

  if (memoryId) {
    const deleted = await db.memory.deleteMany({ where: { id: memoryId, agentId: id } })
    if (deleted.count === 0) return NextResponse.json({ error: '记忆不存在' }, { status: 404 })
    return NextResponse.json({ ok: true })
  }

  return NextResponse.json({ error: '需要 memoryId 或 clearAll 参数' }, { status: 400 })
}
