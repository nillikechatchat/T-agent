import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  stepFindMany: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    personalGoalStep: { findMany: mocks.stepFindMany },
  },
}))

import {
  buildPersonalGoalReplay,
  type GoalReplayRow,
} from '@/lib/personal-goal-replay'
import {
  selectPersonalGoalAdvanceGateWithMoonBit,
} from '@/lib/constraint/moonbit-runtime'

const now = new Date(2026, 11, 30, 9, 0, 0)

function attemptRow(
  goalId: string,
  goalTitle: string,
  day: number,
  status: 'completed' | 'failed'
): GoalReplayRow {
  return {
    goalId,
    goalTitle,
    stepTitle: `${status}-${day}`,
    status,
    startedAt: new Date(2026, 11, day, 9, 0, 0),
  }
}

function mixedHistory(goalId: string, goalTitle: string, days = 12): GoalReplayRow[] {
  return Array.from({ length: days }, (_, index) => attemptRow(
    goalId,
    goalTitle,
    index + 1,
    index < 2 ? 'completed' : 'failed'
  ))
}

describe('personal goal replay', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.stepFindMany.mockResolvedValue([])
  })

  it('exposes the MoonBit goal advance gate decision', () => {
    const blocked = selectPersonalGoalAdvanceGateWithMoonBit({
      goalId: 'goal-x',
      replayVerdict: 'not_beneficial',
      replayConfidence: 80,
      recentFailureStreak: 2,
      judgedAttempts: 10,
      failedAttempts: 8,
      successRate: 20,
    })
    expect(blocked).toEqual({
      goalId: 'goal-x',
      gate: 'block',
      reasonCode: 'replay_hold',
      confidence: 80,
      suppressed: true,
    })

    const allowed = selectPersonalGoalAdvanceGateWithMoonBit({
      goalId: 'goal-y',
      replayVerdict: 'promising',
      replayConfidence: 76,
      recentFailureStreak: 0,
      judgedAttempts: 9,
      failedAttempts: 2,
      successRate: 78,
    })
    expect(allowed.gate).toBe('allow')
    expect(allowed.suppressed).toBe(false)
  })

  it('stages a walk-forward hold when most judged attempts fail', async () => {
    const report = await buildPersonalGoalReplay('agent-1', {
      now,
      rows: mixedHistory('goal-a', '季度规划'),
    })

    expect(report.totalGoals).toBe(1)
    const entry = report.replays[0]
    expect(entry).toEqual(expect.objectContaining({
      goalId: 'goal-a',
      goalTitle: '季度规划',
      totalAttempts: 12,
      judgedAttempts: 10,
      coverage: 83,
      completedAttempts: 2,
      failedAttempts: 10,
      successRate: 17,
      matchedAttempts: 3,
      mismatchAttempts: 7,
      verdict: 'not_beneficial',
      reasonCode: 'negative_uplift',
      recommendation: 'hold',
      gate: 'block',
      gateReasonCode: 'failure_streak',
      gateConfidence: 92,
      suppressed: true,
      recentFailureStreak: 10,
    }))
    expect(entry.confidence).toBeGreaterThanOrEqual(60)
    expect(entry.uplift).toBeLessThan(0)
    expect(entry.statement).toContain('已暂缓自动推进')
    expect(entry.statement).toContain('最近连续 10 次执行失败')
  })

  it('keeps advancement allowed when history has no failure contrast or is still sparse', async () => {
    const rows = [
      ...Array.from({ length: 10 }, (_, index) => attemptRow(
        'goal-b',
        '建立知识库',
        index + 1,
        'completed'
      )),
      ...Array.from({ length: 12 }, (_, index) => attemptRow(
        'goal-c',
        '健身计划',
        index + 1,
        'failed'
      )),
    ]
    const report = await buildPersonalGoalReplay('agent-1', { now, rows })

    expect(report.totalGoals).toBe(2)
    const clean = report.replays.find((entry) => entry.goalId === 'goal-b')
    expect(clean).toEqual(expect.objectContaining({
      matchedAttempts: 8,
      mismatchAttempts: 0,
      verdict: 'insufficient',
      reasonCode: 'insufficient_contrast',
      gate: 'allow',
      suppressed: false,
      successRate: 100,
    }))
    const allFailed = report.replays.find((entry) => entry.goalId === 'goal-c')
    expect(allFailed).toEqual(expect.objectContaining({
      matchedAttempts: 0,
      mismatchAttempts: 10,
      verdict: 'insufficient',
      reasonCode: 'insufficient_contrast',
      gate: 'block',
      gateReasonCode: 'failure_streak',
      suppressed: true,
      recentFailureStreak: 12,
    }))
  })

  it('returns an empty report when there is no attempt history', async () => {
    const report = await buildPersonalGoalReplay('agent-1', { now })

    expect(report.totalGoals).toBe(0)
    expect(report.replays).toEqual([])
    expect(report.summary).toContain('等待样本')
    expect(mocks.stepFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        goal: { agentId: 'agent-1', status: { in: ['active', 'waiting_user'] } },
        status: { in: ['completed', 'failed'] },
      }),
      take: 400,
    }))
  })

  it('queries attempts by agent isolation and skips rows outside the window', async () => {
    mocks.stepFindMany.mockResolvedValue([
      {
        goalId: 'goal-a',
        title: '较早步骤',
        status: 'failed',
        startedAt: new Date(2026, 2, 1, 9, 0, 0),
        goal: { title: '季度规划' },
      },
      {
        goalId: 'goal-a',
        title: '最近步骤',
        status: 'completed',
        startedAt: new Date(2026, 11, 29, 9, 0, 0),
        goal: { title: '季度规划' },
      },
    ])

    const report = await buildPersonalGoalReplay('agent-1', { now })

    expect(mocks.stepFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        goal: { agentId: 'agent-1', status: { in: ['active', 'waiting_user'] } },
      }),
    }))
    expect(report.replays[0]).toEqual(expect.objectContaining({
      goalId: 'goal-a',
      totalAttempts: 1,
      completedAttempts: 1,
    }))
    expect(report.replays[0].statement).toContain('样本不足')
  })
})
