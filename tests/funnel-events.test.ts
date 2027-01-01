import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  findMany: vi.fn(),
  upsert: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: { setting: { findUnique: mocks.findUnique, findMany: mocks.findMany, upsert: mocks.upsert } },
}))

import {
  funnelDayKey,
  listFunnelEvents,
  recordFunnelEvent,
  summarizeFunnel,
  type FunnelDayEvent,
} from '@/lib/funnel-events'

const day = new Date('2027-03-10T08:00:00.000Z')

describe('funnel events', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('首次写入创建计数 1', async () => {
    mocks.findUnique.mockResolvedValue(null)
    mocks.upsert.mockResolvedValue({})
    const ok = await recordFunnelEvent('upgrade_hint_impression', { now: day })
    expect(ok).toBe(true)
    expect(mocks.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { key: 'funnel:2027-03-10:upgrade_hint_impression' },
      create: expect.objectContaining({ category: 'funnel' }),
    }))
    const value = JSON.parse(mocks.upsert.mock.calls[0][0].create.value)
    expect(value).toEqual({ date: '2027-03-10', kind: 'upgrade_hint_impression', count: 1 })
  })

  it('累加已有计数并容忍损坏 JSON', async () => {
    mocks.findUnique.mockResolvedValue({ value: JSON.stringify({ count: 5 }) })
    mocks.upsert.mockResolvedValue({})
    await recordFunnelEvent('plan_viewed', { now: day, increment: 2 })
    const value = JSON.parse(mocks.upsert.mock.calls[0][0].update.value)
    expect(value.count).toBe(7)

    mocks.upsert.mockClear()
    mocks.findUnique.mockResolvedValue({ value: 'not-json' })
    await recordFunnelEvent('plan_viewed', { now: day })
    expect(JSON.parse(mocks.upsert.mock.calls[0][0].update.value).count).toBe(1)
  })

  it('写入异常时返回 false', async () => {
    mocks.findUnique.mockRejectedValue(new Error('db down'))
    const ok = await recordFunnelEvent('checkout_started', { now: day })
    expect(ok).toBe(false)
  })

  it('listFunnelEvents 过滤旧日期与非法数据', async () => {
    mocks.findMany.mockResolvedValue([
      { value: JSON.stringify({ date: '2027-03-10', kind: 'checkout_started', count: 2 }) },
      { value: JSON.stringify({ date: '2026-01-01', kind: 'checkout_started', count: 9 }) },
      { value: JSON.stringify({ date: '2027-03-10', kind: 'bogus', count: 1 }) },
      { value: 'bad' },
    ])
    const events = await listFunnelEvents({ days: 7, now: day })
    expect(events).toEqual([{ date: '2027-03-10', kind: 'checkout_started', count: 2 }])
  })

  it('summarizeFunnel 计算转化率且分母为 0 返回 0', () => {
    const events: FunnelDayEvent[] = [
      { date: '2027-03-10', kind: 'upgrade_hint_impression', count: 40 },
      { date: '2027-03-10', kind: 'upgrade_hint_click', count: 10 },
      { date: '2027-03-10', kind: 'checkout_started', count: 6 },
      { date: '2027-03-10', kind: 'checkout_completed', count: 3 },
    ]
    expect(summarizeFunnel(events)).toEqual({
      upgradeHintImpressions: 40,
      upgradeHintClicks: 10,
      planViewed: 0,
      checkoutStarted: 6,
      checkoutCompleted: 3,
      clickThroughRate: 0.25,
      checkoutStartRate: 0.6,
      checkoutCompletionRate: 0.5,
    })
    expect(summarizeFunnel([])).toMatchObject({
      clickThroughRate: 0,
      checkoutStartRate: 0,
      checkoutCompletionRate: 0,
    })
  })

  it('funnelDayKey 使用 UTC 日期', () => {
    expect(funnelDayKey(day)).toBe('2027-03-10')
  })
})
