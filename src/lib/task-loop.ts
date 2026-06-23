// ====================================================
// 任务循环控制（Task Loop Controller）
// 借鉴 openjiuwen DeepAgent 的 follow_up / steer / abort 设计
// 支持：
// 1. follow_up：外部追加后续输入，让 Agent 继续处理
// 2. steer：中途纠偏/转向，优先级高于 follow_up
// 3. abort：中止当前循环
// 4. 持久化到 db.taskLoop，支持断点恢复
// ====================================================

import { db } from '@/lib/db'

// 任务循环状态
export type TaskLoopStatus = 'idle' | 'running' | 'paused' | 'aborted' | 'completed'

// 任务循环事件
export interface TaskLoopEvent {
  type: 'follow_up' | 'steer' | 'abort' | 'turn_complete' | 'terminated'
  message?: string
  turn?: number
}

// invokeFn 的返回值：输出内容 + 是否应该继续
export interface InvokeResult {
  output: string
  shouldContinue: boolean
}

/**
 * 任务循环控制器
 * 负责管理一个 Agent 的多轮自主循环：
 * - 主循环按 turn 推进，每轮调用 invokeFn
 * - 支持外部通过 followUp / steer 注入新输入
 * - 支持中途 abort
 * - 状态可持久化到 DB
 */
export class TaskLoopController {
  private loopId: string
  private agentId: string
  private conversationId: string
  private status: TaskLoopStatus
  private followUpQueue: string[]
  private steeringQueue: string[]
  private aborted: boolean
  private currentTurn: number
  private maxTurns: number
  private eventHandlers: Array<(event: TaskLoopEvent) => void>

  constructor(agentId: string, conversationId: string, maxTurns: number = 20) {
    this.loopId = ''
    this.agentId = agentId
    this.conversationId = conversationId
    this.status = 'idle'
    this.followUpQueue = []
    this.steeringQueue = []
    this.aborted = false
    this.currentTurn = 0
    this.maxTurns = maxTurns
    this.eventHandlers = []
  }

  /**
   * 启动主循环
   * @param initialInput 初始输入
   * @param invokeFn 每轮调用的执行函数，接收输入返回输出与是否继续
   * @returns 最终输出
   */
  async start(
    initialInput: string,
    invokeFn: (input: string) => Promise<InvokeResult>
  ): Promise<string> {
    this.status = 'running'
    this.aborted = false
    this.currentTurn = 0

    let currentInput = initialInput
    let lastOutput = ''

    // 主循环
    while (true) {
      // 0. 检查是否已被中止
      if (this.aborted) {
        this.status = 'aborted'
        this.emit({ type: 'abort', message: '任务循环被中止', turn: this.currentTurn })
        return lastOutput
      }

      // 1. 调用 invokeFn 执行当前轮次
      const result = await invokeFn(currentInput)
      lastOutput = result.output
      this.currentTurn += 1

      // 发出轮次完成事件
      this.emit({ type: 'turn_complete', message: result.output, turn: this.currentTurn })

      // 2. 检查 aborted（invokeFn 执行期间可能被 abort）
      if (this.aborted) {
        this.status = 'aborted'
        this.emit({ type: 'abort', message: '任务循环被中止', turn: this.currentTurn })
        return lastOutput
      }

      // 3. 检查 steeringQueue（优先级高于 follow_up）
      if (this.steeringQueue.length > 0) {
        currentInput = this.steeringQueue.shift()!
        this.emit({ type: 'steer', message: currentInput, turn: this.currentTurn })
        continue
      }

      // 4. 检查 followUpQueue
      if (this.followUpQueue.length > 0) {
        currentInput = this.followUpQueue.shift()!
        this.emit({ type: 'follow_up', message: currentInput, turn: this.currentTurn })
        continue
      }

      // 5. 如果 shouldContinue 为 false 或达到最大轮次，终止循环
      if (!result.shouldContinue || this.currentTurn >= this.maxTurns) {
        this.status = 'completed'
        this.emit({
          type: 'terminated',
          message: this.currentTurn >= this.maxTurns ? '达到最大轮次' : 'Agent 判断无需继续',
          turn: this.currentTurn,
        })
        return lastOutput
      }

      // 6. 否则继续循环：以当前输出作为下一轮输入（自驱动）
      currentInput = result.output
    }
  }

  /** 推入 follow_up 消息（后续追加输入） */
  followUp(msg: string): void {
    this.followUpQueue.push(msg)
  }

  /** 推入 steer 消息（中途纠偏/转向，优先级高于 follow_up） */
  steer(msg: string): void {
    this.steeringQueue.push(msg)
  }

  /** 中止当前循环 */
  abort(): void {
    this.aborted = true
  }

  /** 获取当前状态 */
  getStatus(): TaskLoopStatus {
    return this.status
  }

  /** 注册事件处理器 */
  onEvent(handler: (event: TaskLoopEvent) => void): void {
    this.eventHandlers.push(handler)
  }

  /** 发出事件给所有已注册的处理器 */
  private emit(event: TaskLoopEvent): void {
    for (const handler of this.eventHandlers) {
      try {
        handler(event)
      } catch (e) {
        // 事件处理器出错不影响主循环
        console.error('[TaskLoop] 事件处理器异常:', e)
      }
    }
  }

  /** 保存到 db.taskLoop（新建或更新） */
  async saveToDb(): Promise<string> {
    const data = {
      agentId: this.agentId,
      conversationId: this.conversationId,
      status: this.status,
      followUpQueue: JSON.stringify(this.followUpQueue),
      steeringQueue: JSON.stringify(this.steeringQueue),
      currentTurn: this.currentTurn,
      maxTurns: this.maxTurns,
      startedAt: this.status === 'running' || this.status === 'completed' || this.status === 'aborted' ? new Date() : null,
      completedAt: this.status === 'completed' || this.status === 'aborted' ? new Date() : null,
    }

    if (this.loopId) {
      // 更新已有记录
      await db.taskLoop.update({
        where: { id: this.loopId },
        data,
      })
      return this.loopId
    } else {
      // 新建记录
      const record = await db.taskLoop.create({ data })
      this.loopId = record.id
      return record.id
    }
  }

  /** 从 DB 加载状态（恢复循环） */
  async loadFromDb(id: string): Promise<boolean> {
    const record = await db.taskLoop.findUnique({ where: { id } })
    if (!record) return false

    this.loopId = record.id
    this.agentId = record.agentId
    this.conversationId = record.conversationId
    this.status = record.status as TaskLoopStatus
    this.currentTurn = record.currentTurn
    this.maxTurns = record.maxTurns
    this.aborted = record.status === 'aborted'

    try {
      this.followUpQueue = JSON.parse(record.followUpQueue || '[]')
    } catch {
      this.followUpQueue = []
    }
    try {
      this.steeringQueue = JSON.parse(record.steeringQueue || '[]')
    } catch {
      this.steeringQueue = []
    }

    return true
  }
}

// ====================================================
// 辅助函数
// ====================================================

/** 查询指定 Agent 当前活跃的任务循环（status=running） */
export async function getActiveTaskLoop(agentId: string): Promise<{
  id: string
  agentId: string
  conversationId: string
  status: string
  currentTurn: number
  maxTurns: number
  followUpQueue: string[]
  steeringQueue: string[]
  startedAt: Date | null
  createdAt: Date
} | null> {
  const record = await db.taskLoop.findFirst({
    where: { agentId, status: 'running' },
    orderBy: { createdAt: 'desc' },
  })
  if (!record) return null

  let followUpQueue: string[] = []
  let steeringQueue: string[] = []
  try {
    followUpQueue = JSON.parse(record.followUpQueue || '[]')
  } catch {}
  try {
    steeringQueue = JSON.parse(record.steeringQueue || '[]')
  } catch {}

  return {
    id: record.id,
    agentId: record.agentId,
    conversationId: record.conversationId,
    status: record.status,
    currentTurn: record.currentTurn,
    maxTurns: record.maxTurns,
    followUpQueue,
    steeringQueue,
    startedAt: record.startedAt,
    createdAt: record.createdAt,
  }
}

/** 创建任务循环记录，返回 ID */
export async function createTaskLoop(
  agentId: string,
  conversationId: string,
  maxTurns: number = 20
): Promise<string> {
  const record = await db.taskLoop.create({
    data: {
      agentId,
      conversationId,
      status: 'idle',
      maxTurns,
    },
  })
  return record.id
}

/** 更新任务循环状态 */
export async function updateTaskLoopStatus(
  id: string,
  status: TaskLoopStatus,
  result?: string
): Promise<void> {
  const now = new Date()
  await db.taskLoop.update({
    where: { id },
    data: {
      status,
      result: result ?? '',
      completedAt: status === 'completed' || status === 'aborted' ? now : null,
    },
  })
}
