import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { getSubagentTasks, createSubagent, executeSubagentTask } from '@/lib/subagent'

export const dynamic = 'force-dynamic'

// 获取当前用户的子智能体任务列表
// query: ?parentAgentId=xxx —— 按父智能体筛选
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const parentAgentId = req.nextUrl.searchParams.get('parentAgentId') || undefined
    const tasks = await getSubagentTasks(parentAgentId as string)
    return NextResponse.json({ tasks })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}

// 创建子智能体并执行任务
// body: { parentAgentId, subagentType, task }
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const body = await req.json()
    const { parentAgentId, subagentType, task } = body

    // 参数校验
    if (!parentAgentId) {
      return NextResponse.json({ error: 'parentAgentId 必填' }, { status: 400 })
    }
    if (!subagentType) {
      return NextResponse.json({ error: 'subagentType 必填' }, { status: 400 })
    }
    if (!task) {
      return NextResponse.json({ error: 'task 必填' }, { status: 400 })
    }

    // 1. 创建子智能体并分配任务
    const { agentId, taskId } = await createSubagent(parentAgentId, subagentType, task)

    // 2. 执行子智能体任务
    const result = await executeSubagentTask(taskId)

    return NextResponse.json({ agentId, taskId, result }, { status: 201 })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
