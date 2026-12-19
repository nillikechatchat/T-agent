// ====================================================
// 子智能体管理（Subagent Management）
// 借鉴 openjiuwen DeepAgent 的 create_subagent 设计
// 支持：
// 1. 父 Agent 创建子 Agent 并分配任务
// 2. 子 Agent 拥有独立工作区与会话
// 3. 异步执行子任务并回传结果
// 4. 任务状态追踪与取消
// ====================================================

import { db } from '@/lib/db'
import { buildSubagentContractPrompt } from '@/lib/engineering-harness'
import { ensureWorkspace } from '@/lib/workspace'

// 子智能体任务信息
export interface SubagentTaskInfo {
  id: string
  parentAgentId: string
  childAgentId: string
  task: string
  status: string // pending, running, completed, failed
  result: string
  conversationId: string
  createdBy: string
  createdAt: Date
  completedAt: Date | null
}

export async function recoverInterruptedSubagentTasks(): Promise<number> {
  const result = await db.subagentTask.updateMany({
    where: { status: 'running' },
    data: {
      status: 'failed',
      completedAt: new Date(),
      result: '[服务重启] 子任务执行中断，可点击重新执行复用原会话。',
    },
  })
  return result.count
}

/**
 * 创建子智能体并分配任务
 * 1. 创建子 Agent（parentId = parentAgentId，type = subagentType）
 * 2. 初始化子 Agent 工作区
 * 3. 创建 SubagentTask 记录
 * @returns { agentId, taskId }
 */
export async function createSubagent(
  parentAgentId: string,
  subagentType: string,
  task: string,
  createdBy = ''
): Promise<{ agentId: string; taskId: string }> {
  // 1. 查询父 Agent 以继承部分配置
  const parentAgent = await db.agent.findUnique({ where: { id: parentAgentId } })
  if (!parentAgent) {
    throw new Error(`父智能体不存在: ${parentAgentId}`)
  }

  // 2. 创建子 Agent
  const childAgent = await db.agent.create({
    data: {
      name: `${parentAgent.name}-子智能体-${subagentType}`,
      description: `子智能体（${subagentType}），任务：${task.slice(0, 100)}`,
      type: subagentType,
      systemPrompt: parentAgent.systemPrompt,
      model: parentAgent.model,
      temperature: parentAgent.temperature,
      status: 'active',
      runtime: parentAgent.runtime,
      runtimeConfig: parentAgent.runtimeConfig,
      parentId: parentAgentId,
      createdBy,
    },
  })

  // 3. 初始化子 Agent 独立工作区
  const workspacePath = await ensureWorkspace(childAgent.id)

  // 将工作区路径回写到 Agent 记录
  await db.agent.update({
    where: { id: childAgent.id },
    data: { workspaceDir: workspacePath },
  })

  // 4. 创建 SubagentTask 记录
  const subagentTask = await db.subagentTask.create({
    data: {
      parentAgentId,
      childAgentId: childAgent.id,
      createdBy,
      task,
      status: 'pending',
    },
  })

  return { agentId: childAgent.id, taskId: subagentTask.id }
}

/**
 * 执行子智能体任务
 * 1. 查询 SubagentTask
 * 2. 创建子会话
 * 3. 调用 hermesChat 执行任务
 * 4. 更新 SubagentTask 状态为 completed，保存 result
 * @returns 执行结果
 */
export async function executeSubagentTask(taskId: string): Promise<string> {
  // 1. 查询任务
  const task = await db.subagentTask.findUnique({ where: { id: taskId } })
  if (!task) {
    throw new Error(`子智能体任务不存在: ${taskId}`)
  }
  if (task.status === 'completed') {
    return task.result
  }
  if (task.status === 'running') {
    throw new Error('子任务正在执行，请勿重复触发')
  }
  if (task.result.includes('任务已取消')) {
    throw new Error('任务已取消，不能重新执行')
  }

  // 2. 标记为运行中
  const claimed = await db.subagentTask.updateMany({
    where: { id: taskId, status: { notIn: ['running', 'completed'] } },
    data: { status: 'running', completedAt: null },
  })
  if (claimed.count === 0) {
    const latest = await db.subagentTask.findUnique({ where: { id: taskId } })
    if (latest?.status === 'completed') return latest.result
    throw new Error('子任务正在执行，请勿重复触发')
  }

  try {
    // 3. 重试时复用已有会话，保留上下文与消息轨迹
    let conversationId = task.conversationId
    if (!conversationId) {
      const conversation = await db.conversation.create({
        data: {
          agentId: task.childAgentId,
          title: `子任务：${task.task.slice(0, 50)}`,
          createdBy: task.createdBy || '',
        },
      })
      conversationId = conversation.id
      await db.subagentTask.update({
        where: { id: taskId },
        data: { conversationId },
      })
    }

    // 4. 动态导入 hermesChat 避免循环依赖
    const { hermesChat } = await import('@/lib/hermes')
    const childAgent = await db.agent.findUnique({
      where: { id: task.childAgentId },
      select: { type: true },
    })
    const contractPrompt = buildSubagentContractPrompt({
      subagentType: childAgent?.type || 'assistant',
      task: task.task,
    })

    // 5. 调用 hermesChat 执行任务
    const result = await hermesChat(
      [
        {
          role: 'user',
          content: contractPrompt,
        },
      ],
      {
        agentId: task.childAgentId,
        conversationId,
        tokenScope: 'subagent',
        userId: task.createdBy || undefined,
      }
    )

    // 6. 保存助手回复到会话消息
    await db.message.create({
      data: {
        conversationId,
        role: 'user',
        content: task.task,
      },
    })
    await db.message.create({
      data: {
        conversationId,
        role: 'assistant',
        content: result.reply,
        tokens: result.totalTokens,
      },
    })

    // 7. 更新 SubagentTask 状态为 completed
    await db.subagentTask.update({
      where: { id: taskId },
      data: {
        status: 'completed',
        result: result.reply,
        completedAt: new Date(),
      },
    })

    return result.reply
  } catch (e) {
    // 执行失败，标记为 failed
    const errorMsg = (e as Error).message
    await db.subagentTask.update({
      where: { id: taskId },
      data: {
        status: 'failed',
        result: `执行失败：${errorMsg}`,
        completedAt: new Date(),
      },
    })
    throw e
  }
}

/**
 * 查询单个子智能体任务
 */
export async function getSubagentTask(taskId: string): Promise<SubagentTaskInfo | null> {
  const task = await db.subagentTask.findUnique({ where: { id: taskId } })
  if (!task) return null
  return toSubagentTaskInfo(task)
}

/**
 * 取消子智能体任务
 * 将状态标记为 failed（若正在运行），并记录取消原因
 */
export async function cancelSubagentTask(taskId: string): Promise<void> {
  const task = await db.subagentTask.findUnique({ where: { id: taskId } })
  if (!task) {
    throw new Error(`子智能体任务不存在: ${taskId}`)
  }
  if (task.status === 'completed') {
    return // 已完成的任务无法取消
  }
  if (task.result.includes('任务已取消')) return

  await db.subagentTask.update({
    where: { id: taskId },
    data: {
      status: 'failed',
      result: task.result ? `${task.result}\n[任务已取消]` : '任务已取消',
      completedAt: new Date(),
    },
  })
}

// 将 DB 记录转换为 SubagentTaskInfo
function toSubagentTaskInfo(task: {
  id: string
  parentAgentId: string
  childAgentId: string
  task: string
  status: string
  result: string
  conversationId: string
  createdBy: string
  createdAt: Date
  completedAt: Date | null
}): SubagentTaskInfo {
  return {
    id: task.id,
    parentAgentId: task.parentAgentId,
    childAgentId: task.childAgentId,
    task: task.task,
    status: task.status,
    result: task.result,
    conversationId: task.conversationId,
    createdBy: task.createdBy || '',
    createdAt: task.createdAt,
    completedAt: task.completedAt,
  }
}

export async function canAccessSubagentTask(
  task: SubagentTaskInfo,
  session: { userId: string; role: string },
): Promise<boolean> {
  if (session.role === 'admin' || task.createdBy === session.userId || task.createdBy === '') return true
  const parent = await db.agent.findUnique({
    where: { id: task.parentAgentId },
    select: { createdBy: true },
  })
  return parent?.createdBy === session.userId
}
