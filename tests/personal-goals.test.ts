import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  goalCreate: vi.fn(),
  goalDelete: vi.fn(),
  goalFindFirst: vi.fn(),
  goalFindUnique: vi.fn(),
  goalFindMany: vi.fn(),
  goalUpdate: vi.fn(),
  goalUpdateMany: vi.fn(),
  stepCreateMany: vi.fn(),
  stepUpdate: vi.fn(),
  stepFindMany: vi.fn(),
  taskCreate: vi.fn(),
  taskFindUnique: vi.fn(),
  executeScheduledTask: vi.fn(),
  memoryFindFirst: vi.fn(),
  memoryCreate: vi.fn(),
  memoryUpdate: vi.fn(),
  recordPersonalOutcome: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    personalGoal: {
      create: mocks.goalCreate,
      delete: mocks.goalDelete,
      findFirst: mocks.goalFindFirst,
      findUnique: mocks.goalFindUnique,
      findMany: mocks.goalFindMany,
      update: mocks.goalUpdate,
      updateMany: mocks.goalUpdateMany,
    },
    personalGoalStep: {
      createMany: mocks.stepCreateMany,
      update: mocks.stepUpdate,
      findMany: mocks.stepFindMany,
    },
    task: {
      create: mocks.taskCreate,
      findUnique: mocks.taskFindUnique,
    },
    memory: {
      findFirst: mocks.memoryFindFirst,
      create: mocks.memoryCreate,
      update: mocks.memoryUpdate,
    },
  },
}))
vi.mock('@/lib/llm', () => ({
  chatCompletion: vi.fn(),
  resolveModel: vi.fn().mockResolvedValue('test-model'),
}))
vi.mock('@/lib/scheduler', () => ({
  executeScheduledTask: mocks.executeScheduledTask,
}))
vi.mock('@/lib/personal-flywheel', () => ({
  recordPersonalOutcome: mocks.recordPersonalOutcome,
}))

import {
  advancePersonalGoal,
  createPersonalGoal,
  normalizeGoalSteps,
  retryPersonalGoal,
  updatePersonalGoalStatus,
} from '@/lib/personal-goals'

describe('personal goals', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.goalCreate.mockResolvedValue({ id: 'goal-1', status: 'active' })
    mocks.stepCreateMany.mockResolvedValue({ count: 2 })
    mocks.goalFindUnique.mockResolvedValue({
      id: 'goal-1',
      agentId: 'personal-1',
      createdBy: 'user-1',
      title: '完成个人知识库',
      description: '整理长期资料',
      successCriteria: '资料可检索',
      priority: 'high',
      autonomyLevel: 'confirm',
      status: 'active',
      deadline: null,
      steps: [
        { id: 'step-1', position: 0, title: '盘点资料', description: '', status: 'pending', taskId: '' },
        { id: 'step-2', position: 1, title: '建立索引', description: '', status: 'pending', taskId: '' },
      ],
    })
    mocks.goalUpdateMany.mockResolvedValue({ count: 1 })
    mocks.goalUpdate.mockResolvedValue({ id: 'goal-1' })
    mocks.taskCreate.mockResolvedValue({ id: 'task-1' })
    mocks.executeScheduledTask.mockResolvedValue({ success: true, reply: '资料已盘点' })
    mocks.memoryFindFirst.mockResolvedValue(null)
    mocks.memoryCreate.mockResolvedValue({ id: 'memory-1' })
    mocks.recordPersonalOutcome.mockResolvedValue({ id: 'candidate-1' })
    mocks.stepFindMany.mockResolvedValue([
      { id: 'step-1', status: 'completed' },
      { id: 'step-2', status: 'pending' },
    ])
  })

  it('normalizes supplied plans and falls back to a safe executable plan', () => {
    expect(normalizeGoalSteps([{ title: '  第一步  ', description: '  执行  ' }], '目标')).toEqual([
      { title: '第一步', description: '执行' },
    ])
    const fallback = normalizeGoalSteps([], '学习 Rust')
    expect(fallback).toHaveLength(4)
    expect(fallback[0].title).toContain('学习 Rust')
  })

  it('creates a goal with supplied steps without calling the planner model', async () => {
    await createPersonalGoal({
      agentId: 'personal-1',
      createdBy: 'user-1',
      title: '完成个人知识库',
      autonomyLevel: 'confirm',
      steps: [
        { title: '盘点资料' },
        { title: '建立索引' },
      ],
    })

    expect(mocks.goalCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        agentId: 'personal-1',
        status: 'active',
        autonomyLevel: 'confirm',
      }),
    }))
    expect(mocks.stepCreateMany).toHaveBeenCalledWith({
      data: [
        { goalId: 'goal-1', position: 0, title: '盘点资料', description: '' },
        { goalId: 'goal-1', position: 1, title: '建立索引', description: '' },
      ],
    })
  })

  it('advances one background step and updates goal progress', async () => {
    const result = await advancePersonalGoal('goal-1')

    expect(result.status).toBe('advanced')
    expect(mocks.taskCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        agentId: 'personal-1',
        title: '[目标推进] 盘点资料',
        scheduleEnabled: false,
      }),
    }))
    expect(mocks.executeScheduledTask).toHaveBeenCalledWith('task-1')
    expect(mocks.goalUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        progress: 50,
        status: 'active',
      }),
    }))
  })

  it('does not run a goal that is already leased or not yet due', async () => {
    mocks.goalUpdateMany.mockResolvedValue({ count: 0 })
    const result = await advancePersonalGoal('goal-1')
    expect(result.status).toBe('skipped')
    expect(mocks.taskCreate).not.toHaveBeenCalled()
  })

  it('turns a user-confirmed suggestion into an executable goal', async () => {
    mocks.goalFindFirst.mockResolvedValue({
      id: 'goal-1',
      status: 'waiting_user',
      autonomyLevel: 'suggest',
    })

    await updatePersonalGoalStatus('personal-1', 'goal-1', 'active')

    expect(mocks.goalUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        status: 'active',
        autonomyLevel: 'confirm',
      }),
    }))
  })

  it('blocks later steps until a failed step is explicitly retried', async () => {
    mocks.goalFindUnique.mockResolvedValue({
      id: 'goal-1',
      agentId: 'personal-1',
      createdBy: 'user-1',
      title: '完成个人知识库',
      description: '整理长期资料',
      successCriteria: '资料可检索',
      priority: 'high',
      autonomyLevel: 'confirm',
      status: 'active',
      deadline: null,
      steps: [
        { id: 'step-1', position: 0, title: '盘点资料', description: '', status: 'failed', taskId: 'task-old' },
        { id: 'step-2', position: 1, title: '建立索引', description: '', status: 'pending', taskId: '' },
      ],
    })

    const result = await advancePersonalGoal('goal-1')

    expect(result.status).toBe('blocked')
    expect(mocks.taskCreate).not.toHaveBeenCalled()
  })

  it('resets a failed step for an explicit user retry', async () => {
    const failedGoal = {
      id: 'goal-1',
      status: 'active',
      steps: [{ id: 'step-1', title: '盘点资料', status: 'failed' }],
    }
    const retriedGoal = {
      ...failedGoal,
      steps: [{ id: 'step-1', title: '盘点资料', status: 'pending' }],
    }
    mocks.goalFindUnique
      .mockResolvedValueOnce(failedGoal)
      .mockResolvedValueOnce(retriedGoal)

    await retryPersonalGoal('goal-1', 'step-1')

    expect(mocks.stepUpdate).toHaveBeenCalledWith({
      where: { id: 'step-1' },
      data: expect.objectContaining({ status: 'pending', taskId: '', result: '' }),
    })
    expect(mocks.goalUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'active' }),
    }))
  })

  it('writes a completed goal back into long-term memory', async () => {
    const now = new Date('2026-12-30T10:00:00.000Z')
    mocks.goalFindUnique.mockResolvedValue({
      id: 'goal-1',
      agentId: 'personal-1',
      createdBy: 'user-1',
      title: '完成个人知识库',
      description: '整理长期资料',
      successCriteria: '资料可检索',
      priority: 'high',
      autonomyLevel: 'confirm',
      status: 'active',
      deadline: null,
      steps: [
        { id: 'step-1', position: 0, title: '盘点资料', description: '', status: 'completed', taskId: 'task-1', result: '已完成盘点' },
      ],
    })

    const result = await advancePersonalGoal('goal-1', now)

    expect(result.status).toBe('completed')
    expect(mocks.memoryCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        agentId: 'personal-1',
        sourceId: 'goal-1',
        tags: 'personal_goal,goal_completed',
      }),
    }))
    expect(mocks.recordPersonalOutcome).toHaveBeenCalledWith(expect.objectContaining({
      agentId: 'personal-1',
      source: 'goal_completed',
      sourceId: 'goal-1',
      category: 'personal_goal',
    }))
    expect(mocks.goalUpdateMany).toHaveBeenLastCalledWith({
      where: { id: 'goal-1', leaseExpiresAt: new Date(now.getTime() + 10 * 60_000) },
      data: { leaseExpiresAt: null },
    })
  })
})
