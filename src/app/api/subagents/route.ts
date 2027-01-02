import { NextRequest, NextResponse } from 'next/server'
import { logger } from '@/lib/logger'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { createSubagent, executeSubagentTask } from '@/lib/subagent'
import { requireAgentAccess } from '@/lib/agent-access'
import { readJsonBody } from '@/lib/json-body'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

// 获取当前用户的子智能体任务列表
// query: ?parentAgentId=xxx —— 按父智能体筛选
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const parentAgentId = req.nextUrl.searchParams.get('parentAgentId') || undefined
    if (parentAgentId && !await requireAgentAccess(parentAgentId, session)) {
      return NextResponse.json({ error: '无权查看该智能体的子任务' }, { status: 403 })
    }
    const where = {
      ...(parentAgentId ? { parentAgentId } : {}),
      ...(session.role === 'admin'
        ? {}
        : {
            OR: [
              { createdBy: session.userId },
              { createdBy: '' },
              { parent: { createdBy: session.userId } },
            ],
          }),
    }
    const tasks = await db.subagentTask.findMany({
      where,
      orderBy: { createdAt: 'desc' },
    })
    return NextResponse.json({ tasks })
  } catch (e) {
    logger.error('子智能体操作失败', { error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '子智能体操作失败' }, { status: 500 })
  }
}

// 创建子智能体并执行任务
// body: { parentAgentId, subagentType, task }
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const parsed = await readJsonBody<any>(req)
    if (!parsed.ok) return parsed.response
    const body = parsed.body
    const { parentAgentId, subagentType, task, autoExecute = true } = body

    // 参数校验
    if (typeof parentAgentId !== 'string' || !parentAgentId.trim() || parentAgentId.length > 128) {
      return NextResponse.json({ error: 'parentAgentId 必填且不超过 128 字符' }, { status: 400 })
    }
    if (typeof subagentType !== 'string' || !subagentType.trim() || subagentType.length > 64) {
      return NextResponse.json({ error: 'subagentType 必填且不超过 64 字符' }, { status: 400 })
    }
    if (typeof task !== 'string' || !task.trim() || task.length > 20_000) {
      return NextResponse.json({ error: 'task 必填且不超过 20000 字符' }, { status: 400 })
    }
    if (!await requireAgentAccess(parentAgentId, session)) {
      return NextResponse.json({ error: '无权使用该父智能体' }, { status: 404 })
    }

    // 1. 创建子智能体并分配任务
    const { agentId, taskId } = await createSubagent(parentAgentId, subagentType, task, session.userId)

    // 2. 默认同步执行；autoExecute=false 仅创建待执行任务，避免长请求阻塞列表操作
    if (autoExecute !== false) {
      const result = await executeSubagentTask(taskId)
      return NextResponse.json({ agentId, taskId, result }, { status: 201 })
    }

    return NextResponse.json({ agentId, taskId, status: 'pending' }, { status: 201 })
  } catch (e) {
    logger.error('子智能体操作失败', { error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '子智能体操作失败' }, { status: 500 })
  }
}
