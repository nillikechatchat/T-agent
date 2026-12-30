import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  taskFindMany: vi.fn(),
  reminderFindMany: vi.fn(),
  approvalFindMany: vi.fn(),
  taskLoopFindMany: vi.fn(),
  memoryBlockFindMany: vi.fn(),
  personalGoalFindMany: vi.fn(),
  personalInboxFindMany: vi.fn(),
  buildPersonalPreferenceMemory: vi.fn(),
  buildPersonalPreferenceReplay: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    task: { findMany: mocks.taskFindMany },
    prospectiveMemory: { findMany: mocks.reminderFindMany },
    approvalSnapshot: { findMany: mocks.approvalFindMany },
    taskLoop: { findMany: mocks.taskLoopFindMany },
    memoryBlock: { findMany: mocks.memoryBlockFindMany },
    personalGoal: { findMany: mocks.personalGoalFindMany },
    personalInboxItem: { findMany: mocks.personalInboxFindMany },
  },
}))
vi.mock('@/lib/personal-preference-memory', () => ({
  buildPersonalPreferenceMemory: mocks.buildPersonalPreferenceMemory,
}))
vi.mock('@/lib/personal-preference-replay', () => ({
  buildPersonalPreferenceReplay: mocks.buildPersonalPreferenceReplay,
}))

import { buildPersonalBrief, buildPersonalContext } from '@/lib/personal-agent'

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
    mocks.personalGoalFindMany.mockResolvedValue([
      {
        id: 'goal-1',
        title: '完成个人知识库',
        description: '整理长期资料',
        progress: 40,
        priority: 'high',
        status: 'active',
        deadline: new Date('2026-12-20T00:00:00.000Z'),
        lastSummary: '已完成资料盘点',
      },
    ])
    mocks.personalInboxFindMany.mockResolvedValue([
      {
        id: 'inbox-1',
        title: '投资人邮件：Q4 数据',
        summary: '需要 48 小时内有初步回复',
        content: '请确认以上数据',
        sender: 'investor@example.com',
        priority: 'urgent',
        status: 'unread',
        dueAt: new Date('2026-12-12T07:00:00.000Z'),
        occurredAt: new Date('2026-12-12T06:30:00.000Z'),
      },
    ])
    mocks.buildPersonalPreferenceMemory.mockResolvedValue({
      generatedAt: now.toISOString(),
      windowDays: 30,
      summary: '已从行为与反馈形成 1 条带置信度的偏好信号',
      signals: [{
        id: 'density:standard',
        kind: 'plan_density',
        label: '计划密度',
        statement: '最近「标准」计划完成率 75%（3/4）',
        status: 'positive',
        confidence: 69,
        sampleSize: 4,
        supportRate: 75,
        evidence: [],
        needsClarification: true,
        clarificationQuestion: '是否希望把标准设为默认密度？',
      }],
      clarifications: [{
        id: 'density:standard',
        signalId: 'density:standard',
        question: '是否希望把「标准」设为默认密度？',
        reason: '最近「标准」计划完成率 75%（3/4）（置信度 69%）',
        confidence: 69,
      }],
    })
    mocks.buildPersonalPreferenceReplay.mockResolvedValue({
      generatedAt: now.toISOString(),
      windowDays: 30,
      totalJudgedDays: 11,
      summary: '离线回放覆盖 1 个偏好维度：0 项显示正向收益，1 项未显示收益；影子执行 2 次，一致率 50%',
      shadow: { runs: 2, judged: 2, agreement: 1, diverged: 1, agreementRate: 50 },
      replays: [{
        kind: 'density',
        label: '计划密度',
        candidate: 'detailed',
        candidateLabel: '详细',
        totalJudgedDays: 11,
        coverage: 100,
        judgedDays: 11,
        matchedDays: 3,
        mismatchDays: 8,
        policyEstimatedRate: 53,
        baselineActualRate: 82,
        uplift: -29,
        lowerBound: -40,
        upperBound: -18,
        verdict: 'not_beneficial',
        reasonCode: 'negative_uplift',
        recommendation: 'hold',
        confidence: 87,
        statement: '离线回放 11 个判定日（覆盖 100%）：按「详细」估计完成率 53%，实际 82%，变化 -29 个百分点（95% 区间 -40..-18），未显示收益，暂不建议自动调整',
      }],
    })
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
      activeGoals: 1,
      inboxItems: 1,
      urgentInbox: 1,
    })
    expect(brief.attention[0]).toEqual(expect.objectContaining({
      id: 'inbox-1',
      kind: 'inbox',
      priority: 'urgent',
      overdue: true,
    }))
    expect(brief.attention.some((item) => item.id === 'task-overdue' && item.overdue)).toBe(true)
    expect(brief.attention.some((item) => item.kind === 'approval')).toBe(true)
    expect(brief.profile[0].label).toBe('user_prefs')
    expect(brief.nextActions[0]).toContain('待审批')
    expect(brief.nextActions.some((action) => action.includes('高优先级收件箱事件'))).toBe(true)
    expect(brief.attention.some((item) => item.kind === 'goal')).toBe(true)
    expect(brief.attention.some((item) => item.kind === 'inbox' && item.overdue)).toBe(true)
    expect(mocks.taskFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ agentId: 'personal-1' }),
    }))
  })

  it('clamps the briefing window to a safe range', async () => {
    const brief = await buildPersonalBrief('personal-1', { now, windowHours: 999 })
    expect(brief.windowHours).toBe(72)
  })

  it('renders live personal state for conversation context', async () => {
    const context = await buildPersonalContext('personal-1', { now, windowHours: 24 })

    expect(context).toContain('Personal Agent 当前状态')
    expect(context).toContain('今日简报')
    expect(context).toContain('提交周报')
    expect(context).toContain('活跃长期目标')
    expect(context).toContain('待处理收件箱')
    expect(context).toContain('偏好因果记忆（由行为与反馈推导，非用户明文设定）')
    expect(context).toContain('[plan_density/positive/置信度 69%/样本 4]')
    expect(context).toContain('待澄清（与当前请求相关时先问用户确认）')
    expect(context).toContain('是否希望把「标准」设为默认密度？')
    expect(context).toContain('偏好回放门控（离线回放与影子执行的自主度约束）')
    expect(context).toContain('[density/not_beneficial/hold]')
    expect(context).toContain('影子执行 2 次，与已投递配置一致率 50%')
    expect(context).toContain('必须先请求用户确认')
  })
})
