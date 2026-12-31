import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '@/lib/db'
import {
  abortTaskLoop,
  canAccessTaskLoop,
  createTaskLoop,
  recoverInterruptedTaskLoops,
  startTaskLoop,
  type TaskLoopRecord,
} from '@/lib/task-loop'

const hermesChat = vi.fn()

vi.mock('@/lib/hermes', () => ({ hermesChat }))

function loop(overrides: Partial<TaskLoopRecord> = {}): TaskLoopRecord {
  const now = new Date()
  return {
    id: 'loop-1',
    agentId: 'agent-1',
    conversationId: '',
    createdBy: 'user-1',
    status: 'idle',
    initialInput: '完成任务',
    followUpQueue: '[]',
    steeringQueue: '[]',
    currentTurn: 0,
    maxTurns: 3,
    result: '',
    startedAt: null,
    completedAt: null,
    createdAt: now,
    ...overrides,
  }
}

async function flushLoop(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0))
  await new Promise((resolve) => setTimeout(resolve, 0))
}

describe('task loop runtime', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(db.taskLoop.update).mockResolvedValue({} as never)
    vi.mocked(db.taskLoop.updateMany).mockResolvedValue({ count: 0 } as never)
  })

  it('creates an owned bounded loop and executes a real Hermes turn', async () => {
    vi.mocked(db.taskLoop.create).mockResolvedValue(loop() as never)
    vi.mocked(db.taskLoop.findUnique).mockResolvedValue(loop() as never)
    hermesChat.mockResolvedValue({ reply: '已完成', totalTokens: 12 })

    const id = await createTaskLoop({
      agentId: 'agent-1', initialInput: '完成任务', maxTurns: 999, createdBy: 'user-1',
    })
    await startTaskLoop(id)
    await flushLoop()

    expect(db.taskLoop.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ maxTurns: 100, createdBy: 'user-1' }),
    })
    expect(hermesChat).toHaveBeenCalledWith(
      [{ role: 'user', content: '完成任务' }],
      expect.objectContaining({ agentId: 'agent-1', userId: 'user-1', tokenScope: 'subagent' }),
    )
    expect(db.taskLoop.update).toHaveBeenLastCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'completed', currentTurn: 1, result: '已完成' }),
    }))
  })

  it('marks execution failures as failed instead of leaving the loop running', async () => {
    vi.mocked(db.taskLoop.findUnique).mockResolvedValue(loop() as never)
    hermesChat.mockRejectedValue(new Error('invalid api key'))

    await startTaskLoop('loop-1')
    await flushLoop()

    expect(db.taskLoop.update).toHaveBeenLastCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        status: 'failed',
        result: expect.stringContaining('invalid api key'),
      }),
    }))
  })

  it('pauses retryable model failures and preserves progress for resume', async () => {
    vi.mocked(db.taskLoop.findUnique).mockResolvedValue(loop({ currentTurn: 1, result: '已完成第一步' }) as never)
    hermesChat.mockRejectedValue(new Error('429 rate limit exceeded'))

    await startTaskLoop('loop-1')
    await flushLoop()

    expect(db.taskLoop.update).toHaveBeenLastCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        status: 'paused',
        currentTurn: 1,
        completedAt: null,
        result: expect.stringContaining('可恢复'),
      }),
    }))
    expect(hermesChat).toHaveBeenCalledWith(
      [{ role: 'user', content: '已完成第一步' }],
      expect.objectContaining({ agentId: 'agent-1' }),
    )
  })

  it('checks owner, administrator and linked-conversation access', async () => {
    const record = loop()
    await expect(canAccessTaskLoop(record, { userId: 'user-1', role: 'user' })).resolves.toBe(true)
    await expect(canAccessTaskLoop(record, { userId: 'admin', role: 'admin' })).resolves.toBe(true)
    await expect(canAccessTaskLoop(record, { userId: 'other', role: 'user' })).resolves.toBe(false)

    vi.mocked(db.conversation.findUnique).mockResolvedValue({ createdBy: 'other' } as never)
    const linked = loop({ createdBy: '', conversationId: 'conv-1' })
    await expect(canAccessTaskLoop(linked, { userId: 'other', role: 'user' })).resolves.toBe(true)
  })

  it('aborts active records and recovers interrupted running loops at startup', async () => {
    vi.mocked(db.taskLoop.updateMany).mockResolvedValue({ count: 2 } as never)

    await abortTaskLoop('loop-1')
    expect(db.taskLoop.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'aborted' }),
    }))

    await expect(recoverInterruptedTaskLoops()).resolves.toBe(2)
    expect(db.taskLoop.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { status: 'running' },
      data: expect.objectContaining({ status: 'paused', completedAt: null }),
    }))
  })
})
