// ====================================================
// A2A 任务生命周期管理器
// 内存缓存 + DB 持久化，管理委派任务和接收任务的状态
// ====================================================

import { randomUUID } from 'crypto'
import type { A2ATask, A2ATaskState, A2ATaskStatus, A2AMessage } from './types'

interface TaskRecord {
  task: A2ATask
  peerId?: string
  peerName?: string
  streamSubscribers: Set<(event: A2ATaskStatus) => void>
}

const taskStore = new Map<string, TaskRecord>()
const MAX_TASKS = 1000

function getOrCreateTask(taskId: string): TaskRecord {
  let record = taskStore.get(taskId)
  if (!record) {
    record = {
      task: {
        id: taskId,
        status: 'submitted',
        history: [],
      },
      streamSubscribers: new Set(),
    }
    taskStore.set(taskId, record)
    pruneIfNeeded()
  }
  return record
}

function pruneIfNeeded(): void {
  if (taskStore.size <= MAX_TASKS) return
  const keys = Array.from(taskStore.keys())
  const excess = taskStore.size - MAX_TASKS
  for (let i = 0; i < excess && i < keys.length; i++) {
    taskStore.delete(keys[i])
  }
}

const TASK_TTL_MS = 30 * 60 * 1000

function cleanupCompleted(): void {
  const now = Date.now()
  for (const [taskId, record] of taskStore) {
    if (
      record.task.status === 'completed' ||
      record.task.status === 'failed' ||
      record.task.status === 'canceled'
    ) {
      const lastEvent = record.task.history?.[record.task.history.length - 1]
      const lastTime = lastEvent ? new Date(lastEvent.messageId || '').getTime() : 0
      if (now - lastTime > TASK_TTL_MS) {
        taskStore.delete(taskId)
      }
    }
  }
}

export class TaskManager {
  createTask(params: {
    message: A2AMessage
    peerId?: string
    peerName?: string
  }): string {
    const taskId = `a2a_${Date.now()}_${randomUUID().slice(0, 8)}`
    const record = getOrCreateTask(taskId)
    record.task.status = 'submitted'
    record.task.history = [params.message]
    record.peerId = params.peerId
    record.peerName = params.peerName
    return taskId
  }

  updateTaskState(taskId: string, state: A2ATaskState, message?: A2AMessage): A2ATaskStatus {
    const record = taskStore.get(taskId)
    if (!record) {
      return { taskId, state: 'unknown', timestamp: new Date().toISOString() }
    }

    record.task.status = state
    if (message) {
      record.task.history = [...(record.task.history || []), message]
    }

    const status: A2ATaskStatus = {
      taskId,
      state,
      timestamp: new Date().toISOString(),
    }

    if (message) {
      status.message = {
        messageId: message.messageId,
        role: 'agent',
        parts: message.parts,
      }
    }

    for (const subscriber of record.streamSubscribers) {
      try { subscriber(status) } catch {}
    }

    if (state === 'completed' || state === 'failed' || state === 'canceled') {
      setTimeout(() => cleanupCompleted(), TASK_TTL_MS + 5000)
    }

    return status
  }

  getTaskStatus(taskId: string): A2ATaskStatus | null {
    const record = taskStore.get(taskId)
    if (!record) return null

    const lastMsg = record.task.history?.[record.task.history.length - 1]
    return {
      taskId,
      state: record.task.status,
      timestamp: new Date().toISOString(),
      message: lastMsg ? {
        messageId: lastMsg.messageId,
        role: 'agent',
        parts: lastMsg.parts,
      } : undefined,
    }
  }

  addMessage(taskId: string, message: A2AMessage): void {
    const record = taskStore.get(taskId)
    if (!record) return
    record.task.history = [...(record.task.history || []), message]
  }

  subscribe(taskId: string, callback: (event: A2ATaskStatus) => void): () => void {
    const record = getOrCreateTask(taskId)
    record.streamSubscribers.add(callback)
    return () => { record.streamSubscribers.delete(callback) }
  }

  cancelTask(taskId: string): boolean {
    const record = taskStore.get(taskId)
    if (!record) return false
    // 当前执行器不支持中断 LLM/工具调用，拒绝伪成功的运行中取消。
    if (record.task.status === 'working') return false
    record.task.status = 'canceled'
    for (const subscriber of record.streamSubscribers) {
      try { subscriber({ taskId, state: 'canceled', timestamp: new Date().toISOString() }) } catch {}
    }
    return true
  }

  getTask(taskId: string): A2ATask | null {
    const record = taskStore.get(taskId)
    return record?.task || null
  }

  listTasks(filter?: { status?: A2ATaskState }): A2ATask[] {
    const tasks = Array.from(taskStore.values()).map(r => r.task)
    if (filter?.status) {
      return tasks.filter(t => t.status === filter.status)
    }
    return tasks
  }
}

let taskManager: TaskManager | null = null

export function getTaskManager(): TaskManager {
  if (!taskManager) taskManager = new TaskManager()
  return taskManager
}
