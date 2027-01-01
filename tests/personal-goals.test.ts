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
  stepDeleteMany: vi.fn(),
  taskCreate: vi.fn(),
  taskUpdate: vi.fn(),
  taskFindUnique: vi.fn(),
  executeScheduledTask: vi.fn(),
  chatCompletion: vi.fn(),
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
      deleteMany: mocks.stepDeleteMany,
    },
    task: {
      create: mocks.taskCreate,
      update: mocks.taskUpdate,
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
  chatCompletion: mocks.chatCompletion,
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
  deletePersonalGoal,
  normalizeGoalSteps,
  replanPersonalGoal,
  retryPersonalGoal,
  reviewPersonalGoals,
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
    mocks.taskUpdate.mockResolvedValue({ id: 'task-1' })
    mocks.executeScheduledTask.mockResolvedValue({ success: true, reply: '资料已盘点' })
    mocks.chatCompletion.mockResolvedValue({
      content: '{"passed":true,"reason":"结果满足步骤要求"}',
    })
    mocks.stepDeleteMany.mockResolvedValue({ count: 1 })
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

  it('deletes a goal scoped to the agent', async () => {
    mocks.goalFindFirst.mockResolvedValue({ id: 'goal-1' })
    mocks.goalDelete.mockResolvedValue({ id: 'goal-1' })
    await expect(deletePersonalGoal('personal-1', 'goal-1')).resolves.toBe(true)
    expect(mocks.goalFindFirst).toHaveBeenCalledWith({
      where: { id: 'goal-1', agentId: 'personal-1' },
      select: { id: true },
    })
    expect(mocks.goalDelete).toHaveBeenCalledWith({ where: { id: 'goal-1' } })
  })

  it('does not delete goals from another agent', async () => {
    mocks.goalFindFirst.mockResolvedValue(null)
    await expect(deletePersonalGoal('personal-1', 'goal-x')).resolves.toBe(false)
    expect(mocks.goalDelete).not.toHaveBeenCalled()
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

  it('fails a step when the result verifier rejects a plausible reply', async () => {
    mocks.chatCompletion.mockResolvedValueOnce({
      content: '{"passed":false,"reason":"结果只有计划，没有实际产出"}',
    })
    mocks.executeScheduledTask.mockResolvedValue({
      success: true,
      reply: '我会先整理资料，再建立索引。',
    })
    mocks.stepFindMany.mockResolvedValue([
      { id: 'step-1', title: '盘点资料', status: 'failed', result: '结果只有计划' },
      { id: 'step-2', title: '建立索引', status: 'pending', result: '' },
    ])

    const result = await advancePersonalGoal('goal-1')

    expect(result.status).toBe('failed')
    expect(mocks.stepUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        status: 'failed',
        verificationNote: '结果只有计划，没有实际产出',
      }),
    }))
    expect(mocks.taskUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'failed' }),
    }))
    expect(mocks.goalUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        lastSummary: expect.stringContaining('未通过验收'),
      }),
    }))
    expect(mocks.recordPersonalOutcome).toHaveBeenCalledWith(expect.objectContaining({
      source: 'goal_failed',
      outcome: expect.objectContaining({
        status: 'failed',
      }),
    }))
    expect(mocks.stepDeleteMany).not.toHaveBeenCalled()
  })

  it('automatically replans remaining steps for an autonomous goal', async () => {
    mocks.goalFindUnique.mockResolvedValue({
      id: 'goal-1',
      agentId: 'personal-1',
      createdBy: 'user-1',
      title: '完成个人知识库',
      description: '整理长期资料',
      successCriteria: '资料可检索',
      priority: 'high',
      autonomyLevel: 'autonomous',
      replanCount: 0,
      status: 'active',
      deadline: null,
      steps: [
        { id: 'step-1', position: 0, title: '盘点资料', description: '', status: 'pending', taskId: '' },
        { id: 'step-2', position: 1, title: '建立索引', description: '', status: 'pending', taskId: '' },
      ],
    })
    mocks.executeScheduledTask.mockResolvedValue({
      success: false,
      reply: '',
      error: 'MCP 服务超时',
    })
    mocks.chatCompletion.mockResolvedValue({
      content: '{"steps":[{"title":"改用本地缓存","description":"避免远程超时"},{"title":"验证本地索引","description":"抽查结果"}]}',
    })
    mocks.stepFindMany.mockResolvedValue([
      { id: 'step-1', title: '盘点资料', status: 'failed', result: 'MCP 服务超时' },
      { id: 'step-2', title: '建立索引', status: 'pending', result: '' },
    ])

    const result = await advancePersonalGoal('goal-1')

    expect(result.status).toBe('replanned')
    expect(mocks.stepDeleteMany).toHaveBeenCalledWith({
      where: { goalId: 'goal-1', status: { not: 'completed' } },
    })
    expect(mocks.stepCreateMany).toHaveBeenLastCalledWith({
      data: [
        { goalId: 'goal-1', position: 0, title: '改用本地缓存', description: '避免远程超时' },
        { goalId: 'goal-1', position: 1, title: '验证本地索引', description: '抽查结果' },
      ],
    })
    expect(mocks.goalUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        status: 'active',
        replanCount: { increment: 1 },
      }),
    }))
  })

  it('stops automatic replanning after reaching the limit', async () => {
    mocks.goalFindUnique.mockResolvedValue({
      id: 'goal-1',
      agentId: 'personal-1',
      createdBy: 'user-1',
      title: '完成个人知识库',
      description: '整理长期资料',
      successCriteria: '资料可检索',
      priority: 'high',
      autonomyLevel: 'autonomous',
      replanCount: 3,
      status: 'active',
      deadline: null,
      steps: [
        { id: 'step-1', position: 0, title: '盘点资料', description: '', status: 'pending', taskId: '' },
      ],
    })
    mocks.executeScheduledTask.mockResolvedValue({
      success: false,
      reply: '',
      error: '依赖服务不可用',
    })
    mocks.stepFindMany.mockResolvedValue([{ id: 'step-1', status: 'failed' }])

    const result = await advancePersonalGoal('goal-1')

    expect(result.status).toBe('failed')
    expect(mocks.stepDeleteMany).not.toHaveBeenCalled()
    expect(mocks.goalUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'active' }),
    }))
  })

  it('manually replans without deleting completed steps', async () => {
    const goalWithFailure = {
      id: 'goal-1',
      agentId: 'personal-1',
      title: '完成个人知识库',
      description: '整理长期资料',
      successCriteria: '资料可检索',
      autonomyLevel: 'confirm',
      replanCount: 1,
      status: 'active',
      steps: [
        { id: 'step-1', position: 0, title: '盘点资料', description: '', status: 'completed', result: '已完成盘点' },
        { id: 'step-2', position: 1, title: '建立索引', description: '', status: 'failed', result: '索引服务超时' },
      ],
    }
    mocks.goalFindUnique
      .mockResolvedValueOnce(goalWithFailure)
      .mockResolvedValueOnce({
        ...goalWithFailure,
        replanCount: 2,
        steps: [
          goalWithFailure.steps[0],
          { id: 'step-3', position: 1, title: '改用本地索引', description: '离线完成', status: 'pending', result: '' },
        ],
      })
    mocks.chatCompletion.mockResolvedValue({
      content: '{"steps":[{"title":"改用本地索引","description":"离线完成"}]}',
    })

    const replanned = await replanPersonalGoal('goal-1', '远程索引服务不可用')

    expect(mocks.stepDeleteMany).toHaveBeenCalledWith({
      where: { goalId: 'goal-1', status: { not: 'completed' } },
    })
    expect(mocks.stepCreateMany).toHaveBeenLastCalledWith({
      data: [
        { goalId: 'goal-1', position: 1, title: '改用本地索引', description: '离线完成' },
      ],
    })
    expect(mocks.goalUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        progress: 50,
        replanCount: { increment: 1 },
      }),
    }))
    expect(replanned?.replanCount).toBe(2)
  })

  it('defers due goals when the offline replay gate blocks advancement', async () => {
    mocks.goalFindMany.mockResolvedValue([{ id: 'goal-1', agentId: 'personal-1' }])
    mocks.stepFindMany.mockResolvedValue(
      Array.from({ length: 12 }, (_, index) => ({
        goalId: 'goal-1',
        title: `步骤 ${index + 1}`,
        status: index < 2 ? 'completed' : 'failed',
        startedAt: new Date(2026, 11, index + 1, 9, 0, 0),
        goal: { title: '完成个人知识库' },
      }))
    )

    const results = await reviewPersonalGoals(new Date(2026, 11, 30, 9, 0, 0))

    expect(results).toEqual([
      expect.objectContaining({
        goalId: 'goal-1',
        status: 'gated',
        gate: 'block',
        reasonCode: 'failure_streak',
      }),
    ])
    expect(mocks.goalUpdateMany).not.toHaveBeenCalled()
    expect(mocks.goalUpdate).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'goal-1' },
      data: expect.objectContaining({
        lastSummary: expect.stringContaining('离线回放门控暂缓自动推进'),
      }),
    }))
  })
})
