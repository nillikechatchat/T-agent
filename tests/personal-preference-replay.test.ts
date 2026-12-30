import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  inboxFindMany: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    personalInboxItem: { findMany: mocks.inboxFindMany },
  },
}))

import {
  buildPersonalPreferenceReplay,
} from '@/lib/personal-preference-replay'
import {
  evaluatePersonalPreferenceReplayWithMoonBit,
} from '@/lib/constraint/moonbit-runtime'
import type { PersonalPreferenceMemory } from '@/lib/personal-preference-memory'

const now = new Date(2026, 11, 30, 9, 0, 0)

function memoryWithDensity(density: 'concise' | 'standard' | 'detailed'): PersonalPreferenceMemory {
  return {
    generatedAt: now.toISOString(),
    windowDays: 30,
    summary: '带置信度的偏好信号',
    signals: [{
      id: `density:${density}`,
      kind: 'plan_density',
      label: '计划密度',
      statement: '测试偏好信号',
      status: 'positive',
      confidence: 69,
      sampleSize: 8,
      supportRate: 75,
      evidence: [],
      needsClarification: false,
      suggestion: { density },
    }],
    clarifications: [],
  }
}

function memoryWithFocus(focusMinutes: number): PersonalPreferenceMemory {
  return {
    generatedAt: now.toISOString(),
    windowDays: 30,
    summary: '带置信度的偏好信号',
    signals: [{
      id: `focus:${focusMinutes}`,
      kind: 'plan_focus',
      label: '专注时长',
      statement: '测试偏好信号',
      status: 'positive',
      confidence: 69,
      sampleSize: 8,
      supportRate: 75,
      evidence: [],
      needsClarification: false,
      suggestion: { focusMinutes },
    }],
    clarifications: [],
  }
}

function planRow(
  dateKey: string,
  density: 'concise' | 'standard' | 'detailed',
  action: 'done' | 'skip',
  options: { focusMinutes?: number; shadow?: Record<string, unknown> } = {}
) {
  return {
    status: action === 'done' ? 'done' : 'archived',
    metadata: JSON.stringify({
      type: 'daily_plan',
      dateKey,
      density,
      focusMinutes: options.focusMinutes ?? 50,
      dailyPlanFeedback: { action, note: '', at: `${dateKey}T09:00:00.000Z` },
      ...(options.shadow ? { preferenceShadow: options.shadow } : {}),
    }),
  }
}

describe('personal preference replay', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.inboxFindMany.mockResolvedValue([])
  })

  it('exposes the MoonBit replay evaluation for paired uplift', () => {
    const result = evaluatePersonalPreferenceReplayWithMoonBit({
      policyKind: 'density',
      policyScores: [100, 0, 100, 0, 100, 0, 100, 100, 0, 100],
      baselineScores: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      matchedDays: 6,
      mismatchDays: 4,
    })

    expect(result).toEqual(expect.objectContaining({
      policyKind: 'density',
      judgedDays: 10,
      uplift: 60,
      lowerBound: 28,
      upperBound: 92,
      verdict: 'promising',
      recommendation: 'suggest',
      confidence: 85,
    }))
  })

  it('replays the candidate density walk-forward without lookahead leakage', async () => {
    const rows = [
      planRow('2026-12-17', 'concise', 'done'),
      planRow('2026-12-18', 'concise', 'done'),
      planRow('2026-12-19', 'standard', 'done'),
      planRow('2026-12-20', 'standard', 'skip'),
      planRow('2026-12-21', 'standard', 'done'),
      planRow('2026-12-22', 'standard', 'skip'),
      planRow('2026-12-23', 'standard', 'skip'),
      planRow('2026-12-24', 'standard', 'skip'),
      planRow('2026-12-25', 'standard', 'skip'),
      planRow('2026-12-26', 'standard', 'skip'),
      planRow('2026-12-27', 'concise', 'done'),
      planRow('2026-12-28', 'concise', 'done'),
      planRow('2026-12-29', 'standard', 'skip'),
      planRow('2026-12-30', 'standard', 'skip'),
    ]
    const report = await buildPersonalPreferenceReplay('agent-1', {
      now,
      windowDays: 30,
      rows,
      memory: memoryWithDensity('concise'),
    })

    const density = report.replays.find((entry) => entry.kind === 'density')
    expect(density).toEqual(expect.objectContaining({
      candidate: 'concise',
      candidateLabel: '精简',
      totalJudgedDays: 14,
      judgedDays: 12,
      matchedDays: 2,
      mismatchDays: 10,
      policyEstimatedRate: 100,
      baselineActualRate: 33,
      uplift: 67,
      verdict: 'promising',
      recommendation: 'suggest',
      coverage: 86,
    }))
    expect(density?.lowerBound).toBeGreaterThanOrEqual(3)
    expect(density?.statement).toContain('估计完成率 100%')
    expect(density?.statement).toContain('实际 33%')

    const focus = report.replays.find((entry) => entry.kind === 'focus')
    expect(focus).toEqual(expect.objectContaining({
      candidate: '50',
      verdict: 'insufficient',
      reasonCode: 'insufficient_contrast',
    }))
    expect(report.totalJudgedDays).toBe(14)
    expect(report.summary).toContain('1 项显示正向收益')
  })

  it('holds a candidate when walk-forward replay shows a negative uplift', async () => {
    const rows = [
      planRow('2026-12-11', 'standard', 'done', { focusMinutes: 50 }),
      planRow('2026-12-12', 'standard', 'done', { focusMinutes: 50 }),
      planRow('2026-12-13', 'standard', 'done', { focusMinutes: 50 }),
      planRow('2026-12-14', 'standard', 'skip', { focusMinutes: 50 }),
      planRow('2026-12-15', 'standard', 'skip', { focusMinutes: 50 }),
      ...[25, 30, 35, 40, 45, 55, 60, 65].map((minutes, index) => planRow(
        `2026-12-${String(16 + index).padStart(2, '0')}`,
        'standard',
        'done',
        { focusMinutes: minutes }
      )),
    ]
    const report = await buildPersonalPreferenceReplay('agent-1', {
      now,
      windowDays: 30,
      rows,
      memory: memoryWithFocus(50),
    })

    const focus = report.replays.find((entry) => entry.kind === 'focus')
    expect(focus).toEqual(expect.objectContaining({
      candidate: '50',
      totalJudgedDays: 13,
      coverage: 85,
      judgedDays: 11,
      matchedDays: 3,
      mismatchDays: 8,
      policyEstimatedRate: 53,
      baselineActualRate: 82,
      uplift: -29,
      verdict: 'not_beneficial',
      recommendation: 'hold',
    }))
    expect(focus?.upperBound).toBeLessThanOrEqual(-3)
    expect(focus?.statement).toContain('暂不建议自动调整')
    expect(report.summary).toContain('1 项未显示收益')
  })

  it('replays focus candidates and ignores days without focus minutes', async () => {
    const rows = [
      {
        status: 'done',
        metadata: JSON.stringify({
          type: 'daily_plan',
          dateKey: '2026-12-18',
          density: 'standard',
          focusMinutes: 25,
          dailyPlanFeedback: { action: 'done', note: '', at: '2026-12-18T09:00:00.000Z' },
        }),
      },
      {
        status: 'done',
        metadata: JSON.stringify({
          type: 'daily_plan',
          dateKey: '2026-12-19',
          density: 'standard',
          focusMinutes: 25,
          dailyPlanFeedback: { action: 'done', note: '', at: '2026-12-19T09:00:00.000Z' },
        }),
      },
      ...Array.from({ length: 8 }, (_, index) => planRow(
        `2026-12-${String(20 + index).padStart(2, '0')}`,
        'standard',
        index < 2 ? 'done' : 'skip',
        { focusMinutes: 50 }
      )),
      {
        status: 'done',
        metadata: JSON.stringify({
          type: 'daily_plan',
          dateKey: '2026-12-28',
          density: 'standard',
          dailyPlanFeedback: { action: 'done', note: '', at: '2026-12-28T09:00:00.000Z' },
        }),
      },
    ]
    const report = await buildPersonalPreferenceReplay('agent-1', {
      now,
      windowDays: 30,
      rows,
      memory: memoryWithFocus(25),
    })

    const focus = report.replays.find((entry) => entry.kind === 'focus')
    expect(focus).toEqual(expect.objectContaining({
      candidate: '25',
      candidateLabel: '25 分钟',
      totalJudgedDays: 10,
    }))
    expect(focus?.judgedDays).toBeLessThanOrEqual(10)
  })

  it('records shadow execution agreement from plan metadata', async () => {
    const rows = [
      planRow('2026-12-29', 'standard', 'done', {
        shadow: {
          policyDensity: 'standard',
          policyFocusMinutes: 50,
          diverged: false,
        },
      }),
      planRow('2026-12-30', 'standard', 'skip', {
        shadow: {
          policyDensity: 'concise',
          policyFocusMinutes: 25,
          diverged: true,
        },
      }),
    ]
    const report = await buildPersonalPreferenceReplay('agent-1', {
      now,
      windowDays: 30,
      rows,
      memory: null,
    })

    expect(report.shadow).toEqual({
      runs: 2,
      judged: 2,
      agreement: 1,
      diverged: 1,
      agreementRate: 50,
    })
    expect(report.replays).toHaveLength(2)
    expect(report.replays.every((entry) => entry.verdict === 'insufficient')).toBe(true)
  })

  it('degrades to an empty report when the database fails', async () => {
    mocks.inboxFindMany.mockRejectedValue(new Error('db down'))

    const report = await buildPersonalPreferenceReplay('agent-1', { now })

    expect(report.replays).toEqual([])
    expect(report.totalJudgedDays).toBe(0)
    expect(report.shadow.runs).toBe(0)
    expect(report.summary).toContain('离线回放与影子执行仍在等待样本')
  })
})
