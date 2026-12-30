import { describe, expect, it } from 'vitest'
import {
  buildPersonalReminderReplay,
  resolveReminderCadenceGate,
  type ReminderReplayFeedbackRow,
} from '@/lib/personal-reminder-replay'
import { resolveReviewDeliveryPolicy } from '@/lib/personal-review-policy'

const NOW = new Date(2027, 0, 4, 9, 0, 0)

const WEEKS = [
  '2026-10-05',
  '2026-10-12',
  '2026-10-19',
  '2026-10-26',
  '2026-11-02',
  '2026-11-09',
  '2026-11-16',
  '2026-11-23',
  '2026-11-30',
  '2026-12-07',
  '2026-12-14',
  '2026-12-21',
  '2026-12-28',
]

function reviewRows() {
  return WEEKS.map((dateKey) => ({ externalId: `weekly-review:${dateKey}` }))
}

function feedbackRows(helpful: (_dateKey: string) => boolean): ReminderReplayFeedbackRow[] {
  return WEEKS.map((dateKey) => ({
    reviewDateKey: dateKey,
    helpfull: helpful(dateKey),
    note: '',
  }))
}

describe('personal reminder replay', () => {
  it('waits for feedback before judging cadence', async () => {
    const report = await buildPersonalReminderReplay('agent-1', {
      now: NOW,
      rows: reviewRows(),
      feedback: [],
    })
    expect(report.replays).toEqual([])
    expect(report.totalReviews).toBe(13)
    expect(report.totalFeedback).toBe(0)
    expect(report.summary).toContain('等待样本')
  })

  it('holds cadence reduction when skipped weeks were helpful', async () => {
    const negativeWeeks = new Set(['2026-10-12', '2026-11-09', '2026-12-07'])
    const report = await buildPersonalReminderReplay('agent-1', {
      now: NOW,
      rows: reviewRows(),
      feedback: feedbackRows((dateKey) => !negativeWeeks.has(dateKey)),
    })
    const entry = report.replays[0]
    expect(entry).toEqual(expect.objectContaining({
      kind: 'reminder_cadence',
      verdict: 'not_beneficial',
      recommendation: 'hold',
      judgedDays: 13,
      matchedDays: 7,
      mismatchDays: 6,
      coverage: 100,
    }))
    expect(entry?.uplift).toBeLessThan(0)
    expect(entry?.statement).toContain('降频未显示收益')

    const policy = resolveReviewDeliveryPolicy([
      { reviewDateKey: '2026-12-28', helpfull: false, note: '' },
    ])
    expect(policy.cadenceWeeks).toBe(2)
    const gated = resolveReminderCadenceGate({
      policy,
      replay: report,
      lowFrequencyNote: false,
    })
    expect(gated.decision.gate).toBe('block')
    expect(gated.decision.reasonCode).toBe('replay_hold')
    expect(gated.decision.cadenceWeeks).toBe(1)
    expect(gated.decision.reduced).toBe(false)
    expect(gated.policy.cadenceWeeks).toBe(1)
    expect(gated.policy.reason).toContain('离线回放')
  })

  it('supports cadence reduction when skipped weeks were unhelpful', async () => {
    const report = await buildPersonalReminderReplay('agent-1', {
      now: NOW,
      rows: reviewRows(),
      feedback: feedbackRows(() => false),
    })
    const entry = report.replays[0]
    expect(entry).toEqual(expect.objectContaining({
      verdict: 'promising',
      recommendation: 'suggest',
      judgedDays: 13,
      matchedDays: 7,
      mismatchDays: 6,
    }))
    expect(entry?.uplift).toBeGreaterThan(0)
    expect(entry?.statement).toContain('支持在负反馈后降频')

    const policy = resolveReviewDeliveryPolicy([
      { reviewDateKey: '2026-12-28', helpfull: false, note: '' },
    ])
    const gated = resolveReminderCadenceGate({
      policy,
      replay: report,
      lowFrequencyNote: false,
    })
    expect(gated.decision.gate).toBe('allow')
    expect(gated.decision.reasonCode).toBe('replay_support')
    expect(gated.decision.cadenceWeeks).toBe(2)
    expect(gated.policy.reason).toContain('离线回放支持')
  })

  it('respects explicit low-frequency requests even when replay holds', async () => {
    const negativeWeeks = new Set(['2026-10-12', '2026-11-09', '2026-12-07'])
    const report = await buildPersonalReminderReplay('agent-1', {
      now: NOW,
      rows: reviewRows(),
      feedback: feedbackRows((dateKey) => !negativeWeeks.has(dateKey)),
    })
    const policy = resolveReviewDeliveryPolicy([
      { reviewDateKey: '2026-12-28', helpfull: true, note: '太频繁了，别每周发' },
    ])
    const gated = resolveReminderCadenceGate({
      policy,
      replay: report,
      lowFrequencyNote: true,
    })
    expect(gated.decision.gate).toBe('allow')
    expect(gated.decision.reasonCode).toBe('explicit_low_frequency_request')
    expect(gated.decision.cadenceWeeks).toBe(2)
  })

  it('fails open to the feedback heuristic without replay evidence', () => {
    const policy = resolveReviewDeliveryPolicy([
      { reviewDateKey: '2026-12-28', helpfull: false, note: '' },
    ])
    const gated = resolveReminderCadenceGate({
      policy,
      replay: null,
      lowFrequencyNote: false,
    })
    expect(gated.decision.gate).toBe('allow')
    expect(gated.decision.reasonCode).toBe('replay_insufficient')
    expect(gated.decision.cadenceWeeks).toBe(2)
  })
})
