import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  taskFindMany: vi.fn(),
  reminderFindMany: vi.fn(),
  approvalFindMany: vi.fn(),
  taskLoopFindMany: vi.fn(),
  memoryBlockFindMany: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    task: { findMany: mocks.taskFindMany },
    prospectiveMemory: { findMany: mocks.reminderFindMany },
    approvalSnapshot: { findMany: mocks.approvalFindMany },
    taskLoop: { findMany: mocks.taskLoopFindMany },
    memoryBlock: { findMany: mocks.memoryBlockFindMany },
  },
}))

import { buildPersonalBrief } from '@/lib/personal-agent'

describe('personal agent brief', () => {
  const now = new Date('2026-12-12T08:00:00.000Z')

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.taskFindMany.mockResolvedValue([
      {
        id: 'task-overdue',
        title: '提交周报',
        description: '整理本周结果',
        prompt: '',
        priority: 'high',
        dueDate: new Date('2026-12-12T06:00:00.000Z'),
      },
      {
        id: 'task-open',
        title: '准备分享',
        description: '',
        prompt: '整理大纲',
        priority: 'medium',
        dueDate: null,
      },
    ])
    mocks.reminderFindMany.mockResolvedValue([
      {
        id: 'reminder-1',
        intention: '下午复盘目标',
        triggerType: 'time',
        triggerAt: new Date('2026-12-12T12:00:00.000Z'),
        contextTags: '',
        importance: 0.9,
      },
    ])
    mocks.approvalFindMany.mockResolvedValue([
      {
        id: 'approval-1',
        pendingToolCall: '{"name":"shell"}',
        approvalLevel: 'high',
        expiresAt: new Date('2026-12-12T09:00:00.000Z'),
      },
    ])
    mocks.taskLoopFindMany.mockResolvedValue([
      {
        id: 'loop-1',
        initialInput: '持续调研个人知识管理',
        currentTurn: 2,
        maxTurns: 8,
        status: 'running',
      },
    ])
    mocks.memoryBlockFindMany.mockResolvedValue([
      { label: 'user_prefs', content: '偏好简洁直接的回复', version: 3 },
    ])
  })

  it('builds a prioritized personal brief from isolated agent data', async () => {
    const brief = await buildPersonalBrief('personal-1', { now, windowHours: 24 })

    expect(brief.agentId).toBe('personal-1')
    expect(brief.counts).toEqual({
      overdueTasks: 1,
      openTasks: 2,
      upcomingReminders: 1,
      pendingApprovals: 1,
      activeTaskLoops: 1,
    })
    expect(brief.attention[0]).toEqual(expect.objectContaining({
      id: 'task-overdue',
      overdue: true,
    }))
    expect(brief.attention[1].kind).toBe('approval')
    expect(brief.profile[0].label).toBe('user_prefs')
    expect(brief.nextActions[0]).toContain('待审批')
    expect(mocks.taskFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ agentId: 'personal-1' }),
    }))
  })

  it('clamps the briefing window to a safe range', async () => {
    const brief = await buildPersonalBrief('personal-1', { now, windowHours: 999 })
    expect(brief.windowHours).toBe(72)
  })
})
