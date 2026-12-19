import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '@/lib/db'
import { recoverInterruptedScheduledTasks } from '@/lib/scheduler'
import { recoverInterruptedSubagentTasks } from '@/lib/subagent'

vi.mock('@/lib/hermes', () => ({ hermesChat: vi.fn() }))

describe('interrupted runtime recovery', () => {
  beforeEach(() => vi.clearAllMocks())

  it('marks stale in-progress scheduled tasks as failed', async () => {
    vi.mocked(db.task.updateMany).mockResolvedValue({ count: 3 })

    await expect(recoverInterruptedScheduledTasks()).resolves.toBe(3)
    expect(db.task.updateMany).toHaveBeenCalledWith({
      where: { status: 'in_progress' },
      data: expect.objectContaining({ status: 'failed', progress: 0 }),
    })
  })

  it('marks stale running subagent tasks as failed and retryable', async () => {
    vi.mocked(db.subagentTask.updateMany).mockResolvedValue({ count: 2 })

    await expect(recoverInterruptedSubagentTasks()).resolves.toBe(2)
    expect(db.subagentTask.updateMany).toHaveBeenCalledWith({
      where: { status: 'running' },
      data: expect.objectContaining({ status: 'failed', completedAt: expect.any(Date) }),
    })
  })
})
