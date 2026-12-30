import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  update: vi.fn(),
  recordPersonalOutcome: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: { personalInboxItem: { findFirst: mocks.findFirst, update: mocks.update } },
}))
vi.mock('@/lib/personal-flywheel', () => ({
  recordPersonalOutcome: mocks.recordPersonalOutcome,
}))

import {
  recordDailyPlanFeedbackFromStatus,
  submitDailyPlanFeedback,
} from '@/lib/personal-daily-plan-feedback'

function planItem(overrides: Record<string, unknown> = {}) {
  return {
    id: 'item-1',
    agentId: 'agent-1',
    source: 'manual',
    externalId: 'daily-plan:2026-12-30',
    status: 'unread',
    priority: 'high',
    metadata: JSON.stringify({
      type: 'daily_plan',
      dateKey: '2026-12-30',
      windowHours: 24,
      focusBlockCount: 2,
      briefAttentionCount: 4,
    }),
    ...overrides,
  }
}

describe('personal daily plan feedback', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.findFirst.mockResolvedValue(planItem())
    mocks.update.mockResolvedValue({ id: 'item-1', status: 'done', metadata: '{}' })
    mocks.recordPersonalOutcome.mockResolvedValue({ id: 'candidate-1' })
  })

  it('rejects invalid date keys or actions without touching the database', async () => {
    expect(await submitDailyPlanFeedback('agent-1', { dateKey: '2026/12/30', action: 'done' }))
      .toEqual({ ok: false, reason: 'invalid' })
    expect(await submitDailyPlanFeedback('agent-1', { dateKey: '2026-12-30', action: 'later' }))
      .toEqual({ ok: false, reason: 'invalid' })
    expect(mocks.findFirst).not.toHaveBeenCalled()
  })

  it('returns not_found when the daily plan was never delivered', async () => {
    mocks.findFirst.mockResolvedValue(null)
    expect(await submitDailyPlanFeedback('agent-1', { dateKey: '2026-12-30', action: 'done' }))
      .toEqual({ ok: false, reason: 'not_found' })
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('marks the plan item done, stores feedback metadata, and records an RSI outcome', async () => {
    const now = new Date('2026-12-30T12:00:00.000Z')
    const result = await submitDailyPlanFeedback(
      'agent-1',
      { dateKey: '2026-12-30', action: 'done', note: '专注块很实用' },
      now
    )

    expect(result.ok).toBe(true)
    expect(mocks.findFirst).toHaveBeenCalledWith({
      where: { agentId: 'agent-1', source: 'manual', externalId: 'daily-plan:2026-12-30' },
    })
    const update = mocks.update.mock.calls[0][0]
    expect(update.where).toEqual({ id: 'item-1' })
    expect(update.data.status).toBe('done')
    const metadata = JSON.parse(update.data.metadata)
    expect(metadata.dailyPlanFeedback).toEqual({
      action: 'done',
      note: '专注块很实用',
      at: now.toISOString(),
    })
    expect(mocks.recordPersonalOutcome).toHaveBeenCalledWith(expect.objectContaining({
      agentId: 'agent-1',
      source: 'daily_plan_feedback',
      sourceId: 'agent-1:2026-12-30:done',
      category: 'personal_daily_plan',
      outcome: expect.objectContaining({
        dateKey: '2026-12-30',
        action: 'done',
        note: '专注块很实用',
        priority: 'high',
        focusBlockCount: 2,
        briefAttentionCount: 4,
      }),
    }))
  })

  it('archives the plan item when skipped', async () => {
    const result = await submitDailyPlanFeedback('agent-1', { dateKey: '2026-12-30', action: 'skip' })

    expect(result.ok).toBe(true)
    expect(mocks.update.mock.calls[0][0].data.status).toBe('archived')
    expect(mocks.recordPersonalOutcome).toHaveBeenCalledWith(expect.objectContaining({
      sourceId: 'agent-1:2026-12-30:skip',
    }))
  })

  it('recovers gracefully when RSI outcome recording fails', async () => {
    mocks.recordPersonalOutcome.mockRejectedValue(new Error('db down'))
    const result = await submitDailyPlanFeedback('agent-1', { dateKey: '2026-12-30', action: 'done' })
    expect(result.ok).toBe(true)
  })

  it('links generic inbox status updates on daily plan items to RSI', async () => {
    const item = { id: 'item-1', metadata: planItem().metadata, priority: 'high' }

    const recorded = await recordDailyPlanFeedbackFromStatus('agent-1', item, 'done')

    expect(recorded).toBe(true)
    expect(mocks.update).toHaveBeenCalledWith({
      where: { id: 'item-1' },
      data: { metadata: expect.stringContaining('"action":"done"') },
    })
    expect(mocks.recordPersonalOutcome).toHaveBeenCalledWith(expect.objectContaining({
      sourceId: 'agent-1:2026-12-30:done',
    }))
  })

  it('does not duplicate feedback for the same action or non-plan items', async () => {
    const withFeedback = JSON.stringify({
      type: 'daily_plan',
      dateKey: '2026-12-30',
      dailyPlanFeedback: { action: 'done', note: '', at: '2026-12-30T12:00:00.000Z' },
    })
    expect(await recordDailyPlanFeedbackFromStatus('agent-1', {
      id: 'item-1', metadata: withFeedback, priority: 'high',
    }, 'done')).toBe(false)

    const regular = JSON.stringify({ type: 'triage' })
    expect(await recordDailyPlanFeedbackFromStatus('agent-1', {
      id: 'item-2', metadata: regular, priority: 'low',
    }, 'done')).toBe(false)

    const pending = planItem().metadata
    expect(await recordDailyPlanFeedbackFromStatus('agent-1', {
      id: 'item-1', metadata: pending, priority: 'high',
    }, 'reading')).toBe(false)
    expect(mocks.update).not.toHaveBeenCalled()
    expect(mocks.recordPersonalOutcome).not.toHaveBeenCalled()
  })
})
