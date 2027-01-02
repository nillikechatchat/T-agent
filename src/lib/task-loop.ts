import { db } from '@/lib/db'
import { createNamedLogger } from '@/lib/logger'
import { classifyLlmError } from '@/lib/llm-retry'
import { safeStreamError } from '@/lib/stream-error'
import { checkUsageQuotaForUser } from '@/lib/usage-quota'

const logger = createNamedLogger('task-loop')

export type TaskLoopStatus = 'idle' | 'running' | 'paused' | 'aborted' | 'completed' | 'failed'

// 任务循环单次启动的最多轮次上限（长任务可分段续跑，不再被 20 轮硬截断）
export const MAX_TASK_LOOP_TURNS = 100

type LoopRuntime = {
  abort: boolean
  followUp: string[]
  steering: string[]
  resumedInput?: string
  promise: Promise<void>
}

export type TaskLoopRecord = {
  id: string
  agentId: string
  conversationId: string
  createdBy: string
  status: string
  initialInput: string
  followUpQueue: string
  steeringQueue: string
  currentTurn: number
  maxTurns: number
  result: string
  startedAt: Date | null
  completedAt: Date | null
  createdAt: Date
}

const globalForTaskLoops = globalThis as unknown as {
  __tagentTaskLoopRuntimes?: Map<string, LoopRuntime>
}

const runtimes = globalForTaskLoops.__tagentTaskLoopRuntimes ?? new Map<string, LoopRuntime>()
globalForTaskLoops.__tagentTaskLoopRuntimes = runtimes

function parseQueue(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value || '[]')
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return []
  }
}

async function findLoop(id: string): Promise<TaskLoopRecord | null> {
  return db.taskLoop.findUnique({ where: { id } }) as Promise<TaskLoopRecord | null>
}

export async function canAccessTaskLoop(
  loop: TaskLoopRecord,
  session: { userId: string; role: string },
): Promise<boolean> {
  if (session.role === 'admin' || loop.createdBy === session.userId || loop.createdBy === '') return true
  if (loop.conversationId) {
    const conversation = await db.conversation.findUnique({
      where: { id: loop.conversationId },
      select: { createdBy: true },
    })
    return conversation?.createdBy === session.userId
  }
  return false
}

export async function createTaskLoop(options: {
  agentId: string
  conversationId?: string
  initialInput: string
  maxTurns?: number
  createdBy: string
}): Promise<string> {
  const maxTurns = Math.min(MAX_TASK_LOOP_TURNS, Math.max(1, Math.floor(options.maxTurns ?? 10)))
  const record = await db.taskLoop.create({
    data: {
      agentId: options.agentId,
      conversationId: options.conversationId || '',
      initialInput: options.initialInput.slice(0, 20_000),
      maxTurns,
      createdBy: options.createdBy,
      status: 'idle',
    },
  })
  return record.id
}

export function isTaskLoopRunning(id: string): boolean {
  return runtimes.has(id)
}

export async function startTaskLoop(id: string, input?: string): Promise<void> {
  if (runtimes.has(id)) return
  const loop = await findLoop(id)
  if (!loop) throw new Error('任务循环不存在')
  const resumedInput = input?.trim()
  if (!loop.initialInput.trim() && !resumedInput) throw new Error('任务循环缺少首轮目标')

  const runtime: LoopRuntime = {
    abort: false,
    followUp: parseQueue(loop.followUpQueue),
    steering: parseQueue(loop.steeringQueue),
    resumedInput,
    promise: Promise.resolve(),
  }
  runtimes.set(id, runtime)
  runtime.promise = executeLoop(id, runtime).finally(() => {
    if (runtimes.get(id) === runtime) runtimes.delete(id)
  })
}

async function executeLoop(id: string, runtime: LoopRuntime): Promise<void> {
  const loop = await findLoop(id)
  if (!loop) return
  const { hermesChat } = await import('@/lib/hermes')
  const maxTurns = Math.min(MAX_TASK_LOOP_TURNS, Math.max(1, loop.maxTurns))
  // 续跑（重启后 paused / 手动恢复）从持久化的当前轮次继续推进。
  const turnOffset = loop.currentTurn
  const turnLimit = turnOffset + maxTurns
  let currentInput =
    runtime.resumedInput ||
    (loop.currentTurn > 0 && loop.result.trim() ? loop.result : loop.initialInput)
  let currentTurn = loop.currentTurn
  let finalResult = loop.result

  await db.taskLoop.update({
    where: { id },
    data: { status: 'running', startedAt: loop.startedAt ?? new Date(), completedAt: null },
  })

  try {
    while (currentTurn < turnLimit && !runtime.abort) {
      const quota = await checkUsageQuotaForUser(loop.createdBy || undefined).catch(() => null)
      if (quota && !quota.ok) {
        await db.taskLoop.update({
          where: { id },
          data: {
            status: 'paused',
            currentTurn,
            result: `${finalResult}\n\n[配额不足，已暂停] ${quota.message}`.slice(-30_000),
            completedAt: null,
          },
        })
        return
      }
      const result = await hermesChat(
        [{ role: 'user', content: currentInput.slice(0, 30_000) }],
        {
          agentId: loop.agentId,
          conversationId: loop.conversationId || undefined,
          userId: loop.createdBy || undefined,
          tokenScope: 'subagent',
          throwOnError: true,
        },
      )
      currentTurn += 1
      finalResult = result.reply.slice(-30_000)

      if (runtime.abort) break
      const steering = runtime.steering.shift()
      const followUp = runtime.followUp.shift()
      currentInput = steering || followUp || result.reply
      const hasQueuedInput = Boolean(steering || followUp)
      const shouldContinue = hasQueuedInput || shouldAutonomouslyContinue(result.reply)

      await persistProgress(id, {
        currentTurn,
        result: finalResult,
        followUpQueue: runtime.followUp,
        steeringQueue: runtime.steering,
        status: runtime.abort
          ? 'aborted'
          : currentTurn >= turnLimit || !shouldContinue ? 'completed' : 'running',
      })

      if (runtime.abort) {
        await db.taskLoop.update({
          where: { id },
          data: { completedAt: new Date() },
        })
        return
      }
      if (!shouldContinue || currentTurn >= turnLimit) return
    }

    await db.taskLoop.update({
      where: { id },
      data: {
        status: 'aborted',
        currentTurn,
        result: finalResult,
        followUpQueue: JSON.stringify(runtime.followUp),
        steeringQueue: JSON.stringify(runtime.steering),
        completedAt: new Date(),
      },
    })
  } catch (error) {
    const err = error as Error
    const info = classifyLlmError(err)
    const recoverable = info.retryable
    const status = recoverable ? 'paused' : 'failed'
    logger.error('任务循环执行失败', {
      loopId: id,
      error: err.message,
      category: info.category,
      recoverable,
    })
    const safeMessage = safeStreamError(err).message
    await db.taskLoop.update({
      where: { id },
      data: {
        status,
        currentTurn,
        result: `${finalResult}\n\n${recoverable ? '[循环已暂停，可恢复]' : '[循环执行失败]'} ${safeMessage}`.slice(-30_000),
        completedAt: recoverable ? null : new Date(),
      },
    }).catch(() => {})
  }
}

function shouldAutonomouslyContinue(reply: string): boolean {
  return /(?:需要继续|下一步|待办|TODO|尚未完成|继续执行)/i.test(reply.slice(-2000))
}

async function persistProgress(
  id: string,
  progress: {
    currentTurn: number
    result: string
    followUpQueue: string[]
    steeringQueue: string[]
    status: string
  },
): Promise<void> {
  const completed = progress.status === 'completed'
  await db.taskLoop.update({
    where: { id },
    data: {
      currentTurn: progress.currentTurn,
      result: progress.result,
      followUpQueue: JSON.stringify(progress.followUpQueue),
      steeringQueue: JSON.stringify(progress.steeringQueue),
      status: progress.status,
      ...(completed ? { completedAt: new Date() } : {}),
    },
  })
}

export async function enqueueTaskLoopMessage(
  id: string,
  type: 'follow_up' | 'steer',
  message: string,
): Promise<void> {
  const loop = await findLoop(id)
  if (!loop) throw new Error('任务循环不存在')
  if (['completed', 'aborted', 'failed'].includes(loop.status) && !isTaskLoopRunning(id)) {
    if (type === 'steer') throw new Error('任务循环已结束，无法纠偏')
    return
  }

  const runtime = runtimes.get(id)
  if (runtime) {
    if (type === 'steer') runtime.steering.push(message)
    else runtime.followUp.push(message)
  }

  const field = type === 'steer' ? 'steeringQueue' : 'followUpQueue'
  const queue = type === 'steer' ? parseQueue(loop.steeringQueue) : parseQueue(loop.followUpQueue)
  queue.push(message)
  await db.taskLoop.update({ where: { id }, data: { [field]: JSON.stringify(queue) } })
}

export async function abortTaskLoop(id: string): Promise<boolean> {
  const runtime = runtimes.get(id)
  if (runtime) runtime.abort = true
  const result = await db.taskLoop.updateMany({
    where: { id, status: { notIn: ['completed', 'aborted', 'failed'] } },
    data: { status: 'aborted', completedAt: new Date() },
  })
  return result.count > 0 || Boolean(runtime)
}

export async function updateTaskLoopStatus(
  id: string,
  status: TaskLoopStatus,
  result?: string,
): Promise<void> {
  if (status === 'aborted') {
    await abortTaskLoop(id)
    return
  }
  await db.taskLoop.update({
    where: { id },
    data: {
      status,
      result: result ?? '',
      completedAt: ['completed', 'aborted', 'failed'].includes(status) ? new Date() : null,
    },
  })
}

export async function recoverInterruptedTaskLoops(): Promise<number> {
  const result = await db.taskLoop.updateMany({
    where: { status: 'running' },
    data: {
      status: 'paused',
      completedAt: null,
    },
  })
  return result.count
}
