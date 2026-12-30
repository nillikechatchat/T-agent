import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  inboxFindMany: vi.fn(),
  reviewFindMany: vi.fn(),
  traceFindMany: vi.fn(),
  memoryFindMany: vi.fn(),
  taskCount: vi.fn(),
  resolveActiveScheduleMutes: vi.fn(),
  getInboxPatrolOverview: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    personalInboxItem: { findMany: mocks.inboxFindMany },
    personalReviewFeedback: { findMany: mocks.reviewFindMany },
    executionTrace: { findMany: mocks.traceFindMany },
    memoryBlock: { findMany: mocks.memoryFindMany },
    task: { count: mocks.taskCount },
  },
}))
vi.mock('@/lib/personal-schedule-mutes', () => ({
  resolveActiveScheduleMutes: mocks.resolveActiveScheduleMutes,
}))
vi.mock('@/lib/personal-inbox-patrol', () => ({
  getInboxPatrolOverview: mocks.getInboxPatrolOverview,
}))

import {
  buildPersonalPreferenceMemory,
} from '@/lib/personal-preference-memory'
import {
  scorePersonalPreferenceEvidenceWithMoonBit,
} from '@/lib/constraint/moonbit-runtime'

const now = new Date(2026, 11, 30, 9, 0, 0)

function planRow(
  dateKey: string,
  density: 'concise' | 'standard' | 'detailed',
  focusMinutes: number,
  action: 'done' | 'skip',
  note = ''
) {
  const at = `${dateKey}T09:00:00.000Z`
  return {
    metadata: JSON.stringify({
      type: 'daily_plan',
      dateKey,
      density,
      focusMinutes,
      dailyPlanFeedback: { action, note, at },
    }),
    updatedAt: new Date(at),
  }
}

describe('personal preference memory', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.inboxFindMany.mockResolvedValue([])
    mocks.reviewFindMany.mockResolvedValue([])
    mocks.traceFindMany.mockResolvedValue([])
    mocks.memoryFindMany.mockResolvedValue([])
    mocks.taskCount.mockResolvedValue(0)
    mocks.resolveActiveScheduleMutes.mockResolvedValue([])
    mocks.getInboxPatrolOverview.mockResolvedValue({ history: [] })
  })

  it('scores preference evidence in MoonBit', () => {
    const scores = scorePersonalPreferenceEvidenceWithMoonBit([
      { id: 'density', supports: 4, contradicts: 1, explicit: false },
      { id: 'explicit', supports: 5, contradicts: 0, explicit: true },
      { id: 'mixed', supports: 2, contradicts: 2, explicit: false },
      { id: 'low', supports: 1, contradicts: 0, explicit: false },
    ])
    const byId = new Map(scores.map((score) => [score.id, score]))

    expect(byId.get('density')).toMatchObject({
      status: 'positive',
      confidence: 69,
      supportRate: 80,
      needsClarification: false,
    })
    expect(byId.get('explicit')).toMatchObject({
      status: 'positive',
      confidence: 93,
      supportRate: 100,
    })
    expect(byId.get('mixed')).toMatchObject({
      status: 'mixed',
      confidence: 40,
      needsClarification: true,
    })
    expect(byId.get('low')).toMatchObject({
      status: 'insufficient',
      confidence: 37,
    })
  })

  it('compares plan densities and focus durations across outcome buckets', async () => {
    mocks.inboxFindMany.mockResolvedValue([
      planRow('2026-12-29', 'standard', 50, 'done'),
      planRow('2026-12-28', 'standard', 50, 'done'),
      planRow('2026-12-27', 'standard', 50, 'done'),
      planRow('2026-12-26', 'standard', 50, 'skip'),
      planRow('2026-12-25', 'concise', 25, 'done', '今天太忙'),
      planRow('2026-12-24', 'concise', 25, 'skip'),
      planRow('2026-12-23', 'concise', 25, 'skip'),
      planRow('2026-12-22', 'concise', 25, 'skip'),
    ])

    const memory = await buildPersonalPreferenceMemory('agent-1', { now, windowDays: 30 })

    const density = memory.signals.find((signal) => signal.kind === 'plan_density')
    expect(density).toMatchObject({
      status: 'positive',
      confidence: 69,
      sampleSize: 8,
      supportRate: 75,
      needsClarification: false,
      suggestion: { density: 'standard' },
    })
    expect(density?.statement).toContain('标准')
    expect(density?.statement).toContain('高于「精简」的 25%')
    expect(density?.evidence.some((entry) => entry.source === 'daily_plan' && entry.summary.includes('精简'))).toBe(true)

    const focus = memory.signals.find((signal) => signal.kind === 'plan_focus')
    expect(focus).toMatchObject({
      status: 'positive',
      confidence: 69,
      sampleSize: 8,
      supportRate: 75,
      suggestion: { focusMinutes: 50 },
    })
    expect(focus?.statement).toContain('高于 25 分钟的 25%')
    expect(memory.clarifications).toHaveLength(0)
    expect(memory.summary).toContain('2 条带置信度的偏好信号')
  })

  it('adds explicit memory as extra evidence and confidence', async () => {
    mocks.inboxFindMany.mockResolvedValue([
      planRow('2026-12-30', 'concise', 25, 'done'),
      planRow('2026-12-29', 'concise', 25, 'done'),
      planRow('2026-12-28', 'standard', 50, 'skip'),
      planRow('2026-12-27', 'standard', 50, 'skip'),
    ])
    mocks.memoryFindMany.mockResolvedValue([{
      label: 'user_prefs',
      content: '每日计划保持精简，专注时段按 25 分钟安排',
      version: 3,
      updatedAt: new Date('2026-12-20T09:00:00.000Z'),
    }])

    const memory = await buildPersonalPreferenceMemory('agent-1', { now, windowDays: 30 })
    const density = memory.signals.find((signal) => signal.kind === 'plan_density')

    expect(density).toMatchObject({ confidence: 81, status: 'positive' })
    expect(density?.evidence).toEqual(expect.arrayContaining([
      expect.objectContaining({
        source: 'memory',
        summary: expect.stringContaining('user_prefs v3'),
      }),
    ]))
    expect(memory.signals.find((signal) => signal.kind === 'plan_focus')).toMatchObject({
      confidence: 81,
    })
  })

  it('asks a clarifying question when plan evidence is mixed', async () => {
    mocks.inboxFindMany.mockResolvedValue([
      planRow('2026-12-30', 'concise', 25, 'done'),
      planRow('2026-12-29', 'concise', 25, 'done'),
      planRow('2026-12-28', 'concise', 25, 'skip'),
      planRow('2026-12-27', 'standard', 50, 'done'),
      planRow('2026-12-26', 'standard', 50, 'skip'),
      planRow('2026-12-25', 'standard', 50, 'skip'),
    ])

    const memory = await buildPersonalPreferenceMemory('agent-1', { now, windowDays: 30 })
    const density = memory.signals.find((signal) => signal.kind === 'plan_density')

    expect(density).toMatchObject({ status: 'mixed', confidence: 62, needsClarification: true })
    expect(memory.clarifications[0]).toEqual(expect.objectContaining({
      signalId: density?.id,
      question: expect.stringContaining('是否希望默认采用「精简」'),
    }))
  })

  it('derives review, patrol and schedule acceptance signals', async () => {
    mocks.reviewFindMany.mockResolvedValue([
      { helpfull: true, note: '重点清晰', reviewDateKey: '2026-12-29', createdAt: new Date('2026-12-29T10:00:00.000Z') },
      { helpfull: true, note: '', reviewDateKey: '2026-12-22', createdAt: new Date('2026-12-22T10:00:00.000Z') },
      { helpfull: true, note: '', reviewDateKey: '2026-12-15', createdAt: new Date('2026-12-15T10:00:00.000Z') },
      { helpfull: false, note: '太泛', reviewDateKey: '2026-12-08', createdAt: new Date('2026-12-08T10:00:00.000Z') },
    ])
    mocks.getInboxPatrolOverview.mockResolvedValue({
      history: [{
        ranAt: '2026-12-29T09:00:00.000Z',
        autoApplied: { processed: 4, archived: 3, tasksCreated: 1 },
        pendingConfirm: [{ itemId: 'inbox-1' }],
        applyCandidates: [],
      }],
    })
    mocks.taskCount.mockResolvedValue(5)
    mocks.resolveActiveScheduleMutes.mockResolvedValue([{
      agentId: 'agent-1',
      goalId: 'goal-1',
      stepId: 'step-1',
      until: '2026-12-31T00:00:00.000Z',
    }])

    const memory = await buildPersonalPreferenceMemory('agent-1', { now, windowDays: 30 })

    expect(memory.signals.find((signal) => signal.kind === 'review_cadence')).toMatchObject({
      status: 'positive',
      confidence: 56,
      sampleSize: 4,
    })
    expect(memory.signals.find((signal) => signal.kind === 'patrol_autonomy')).toMatchObject({
      status: 'positive',
      confidence: 69,
      sampleSize: 5,
    })
    expect(memory.signals.find((signal) => signal.kind === 'schedule_acceptance')).toMatchObject({
      status: 'positive',
      confidence: 76,
      sampleSize: 6,
      supportRate: 83,
    })
  })

  it('aggregates repeated correction themes into a preference signal', async () => {
    mocks.traceFindMany.mockResolvedValue([
      { correctionText: '以后回答简洁一点，别写太多', createdAt: new Date('2026-12-29T09:00:00.000Z') },
      { correctionText: '简洁直接就好，少说背景', createdAt: new Date('2026-12-28T09:00:00.000Z') },
      { correctionText: '这次先确认再执行', createdAt: new Date('2026-12-27T09:00:00.000Z') },
    ])

    const memory = await buildPersonalPreferenceMemory('agent-1', { now, windowDays: 30 })
    const theme = memory.signals.find((signal) => signal.id === 'correction:concise')

    expect(theme).toMatchObject({
      kind: 'correction_theme',
      status: 'positive',
      confidence: 64,
      sampleSize: 2,
    })
    expect(theme?.evidence).toHaveLength(2)
    expect(memory.signals.some((signal) => signal.id === 'correction:confirm_first')).toBe(false)
  })

  it('returns an accumulating summary when there is no evidence yet', async () => {
    const memory = await buildPersonalPreferenceMemory('agent-1', { now, windowDays: 30 })

    expect(memory.signals).toEqual([])
    expect(memory.clarifications).toEqual([])
    expect(memory.windowDays).toBe(30)
    expect(memory.summary).toContain('偏好证据仍在积累')
  })

  it('degrades to an empty memory when every query fails', async () => {
    mocks.inboxFindMany.mockRejectedValue(new Error('db down'))
    mocks.reviewFindMany.mockRejectedValue(new Error('db down'))
    mocks.traceFindMany.mockRejectedValue(new Error('db down'))
    mocks.memoryFindMany.mockRejectedValue(new Error('db down'))
    mocks.taskCount.mockRejectedValue(new Error('db down'))
    mocks.resolveActiveScheduleMutes.mockRejectedValue(new Error('db down'))
    mocks.getInboxPatrolOverview.mockRejectedValue(new Error('db down'))

    const memory = await buildPersonalPreferenceMemory('agent-1', { now, windowDays: 30 })

    expect(memory.signals).toEqual([])
    expect(memory.clarifications).toEqual([])
    expect(memory.summary).toContain('偏好证据仍在积累')
  })
})
