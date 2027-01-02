// ====================================================
// A2A Server — 暴露 T-agent 能力给外部 Agent 系统
// 提供 Agent Card 端点 + Task 创建 / 状态查询 / 取消
// ====================================================

import type { AgentCard, A2ATaskStatus, A2ATaskState, A2AMessage } from './types'
import { generateAgentCard } from './agent-card'
import { getTaskManager } from './task-manager'
import { logger } from '@/lib/logger'

export class A2AServer {
  private baseUrl: string
  private agentId: string

  constructor(baseUrl: string, agentId: string) {
    this.baseUrl = baseUrl
    this.agentId = agentId
  }

  getAgentCard(params?: { name?: string; description?: string; skills?: AgentCard['skills'] }): AgentCard {
    return generateAgentCard({
      baseUrl: this.baseUrl,
      agentId: this.agentId,
      ...params,
    })
  }

  async handleTaskSend(params: {
    id?: string
    message: A2AMessage
    acceptedOutputModes?: string[]
  }): Promise<A2ATaskStatus> {
    const taskManager = getTaskManager()
    const taskId = taskManager.createTask({
      message: params.message,
      peerName: 'external',
    })

    const taskText = (params.message.parts || [])
      .map((part) => (typeof part?.text === 'string' ? part.text : ''))
      .join('\n\n')
      .slice(0, 20_000)
    const messageId = `msg_${Date.now()}`

    taskManager.updateTaskState(taskId, 'working', {
      messageId,
      role: 'agent',
      parts: [{ type: 'text', text: '任务已接收，正在处理中…' }],
    })

    // 异步执行任务（fire-and-forget），完成后更新状态
    ;(async () => {
      try {
        const { hermesChat } = await import('@/lib/hermes')
        const result = await hermesChat(
          [{ role: 'user', content: taskText || '请开始处理' }],
          { agentId: this.agentId, conversationId: taskId }
        )
        taskManager.updateTaskState(taskId, 'completed', {
          messageId: `msg_${Date.now()}`,
          role: 'agent',
          parts: [{ type: 'text', text: result.reply }],
        })
      } catch (e) {
        logger.error('A2A 任务执行失败', { taskId, agentId: this.agentId, error: e instanceof Error ? e.message : String(e) })
        taskManager.updateTaskState(taskId, 'failed', {
          messageId: `msg_${Date.now()}`,
          role: 'agent',
          parts: [{ type: 'text', text: '任务执行失败，请稍后重试' }],
        })
      }
    })()

    return taskManager.getTaskStatus(taskId)!
  }

  getTaskStatus(taskId: string): A2ATaskStatus | null {
    const taskManager = getTaskManager()
    return taskManager.getTaskStatus(taskId)
  }

  updateTask(taskId: string, state: A2ATaskState, message?: A2AMessage): A2ATaskStatus {
    const taskManager = getTaskManager()
    return taskManager.updateTaskState(taskId, state, message)
  }

  cancelTask(taskId: string): boolean {
    const taskManager = getTaskManager()
    return taskManager.cancelTask(taskId)
  }
}

export function createA2AServer(baseUrl: string, agentId: string): A2AServer {
  return new A2AServer(baseUrl, agentId)
}
