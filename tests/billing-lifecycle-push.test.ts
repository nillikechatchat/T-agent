import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  getBillingPlans: vi.fn(),
  listSubscriptionReminders: vi.fn(),
  listTrialConversionAlerts: vi.fn(),
  listAllOpenBillingAlerts: vi.fn(),
  hasSubscribedPushChannel: vi.fn(),
  dispatchUserPush: vi.fn(),
}))

vi.mock('@/lib/billing', () => ({ getBillingPlans: mocks.getBillingPlans }))
vi.mock('@/lib/payments', () => ({
  listSubscriptionReminders: mocks.listSubscriptionReminders,
  listTrialConversionAlerts: mocks.listTrialConversionAlerts,
  listAllOpenBillingAlerts: mocks.listAllOpenBillingAlerts,
}))
vi.mock('@/lib/personal-push', () => ({
  hasSubscribedPushChannel: mocks.hasSubscribedPushChannel,
  dispatchUserPush: mocks.dispatchUserPush,
}))

import { notifyBillingLifecyclePushes } from '@/lib/billing-lifecycle-push'

const NOW = new Date('2026-12-30T09:00:00.000Z')

describe('billing lifecycle push', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getBillingPlans.mockReturnValue([
      { id: 'pro', name: '专业版' },
      { id: 'team', name: '团队版' },
    ])
    mocks.listSubscriptionReminders.mockResolvedValue([])
    mocks.listTrialConversionAlerts.mockResolvedValue([])
    mocks.listAllOpenBillingAlerts.mockResolvedValue([])
    mocks.hasSubscribedPushChannel.mockResolvedValue(true)
    mocks.dispatchUserPush.mockResolvedValue({ delivered: 1, failed: 0, skipped: 0 })
  })

  it('pushes renewal, trial and payment failure alerts with stable dedupe keys', async () => {
    mocks.listSubscriptionReminders.mockResolvedValue([
      {
        id: 'reminder-1',
        userId: 'u1',
        planId: 'pro',
        status: 'active',
        isTrial: false,
        daysLeft: 2,
        currentPeriodEnd: '2027-01-01T00:00:00.000Z',
      },
      {
        id: 'reminder-trial',
        userId: 'u2',
        planId: 'pro',
        status: 'trialing',
        isTrial: true,
        daysLeft: 1,
        currentPeriodEnd: '2026-12-31T00:00:00.000Z',
      },
    ])
    mocks.listTrialConversionAlerts.mockResolvedValue([
      {
        id: 'trial-1',
        userId: 'u3',
        planId: 'team',
        daysLeft: 1,
        isExpired: false,
        trialEndsAt: '2026-12-31T00:00:00.000Z',
      },
      {
        id: 'trial-expired',
        userId: 'u4',
        planId: 'team',
        daysLeft: 0,
        isExpired: true,
        trialEndsAt: '2026-12-29T00:00:00.000Z',
      },
    ])
    mocks.listAllOpenBillingAlerts.mockResolvedValue([
      {
        id: 'billing-alert:u5:sub_1',
        provider: 'stripe',
        type: 'payment_failed',
        userId: 'u5',
        subscriptionId: 'sub_1',
        invoiceId: 'in_1',
        amount: 99,
        message: '扣款失败',
        status: 'open',
        createdAt: '2026-12-30T08:00:00.000Z',
        updatedAt: '2026-12-30T08:00:00.000Z',
      },
    ])

    const result = await notifyBillingLifecyclePushes(NOW)

    expect(result).toEqual({ scanned: 4, attempted: 4, delivered: 4, failed: 0, skipped: 0 })
    expect(mocks.hasSubscribedPushChannel).toHaveBeenCalledWith('u1', 'billing_reminder')
    expect(mocks.dispatchUserPush).toHaveBeenCalledTimes(4)

    const calls = mocks.dispatchUserPush.mock.calls
    expect(calls[0][0]).toBe('u1')
    expect(calls[0][1]).toBe('billing_reminder')
    expect(calls[0][2]).toBe('renewal:u1:2027-01-01:active')
    expect(calls[0][3]).toEqual(expect.objectContaining({
      kind: 'billing_reminder',
      reason: 'subscription_renewal',
      planName: '专业版',
      daysLeft: 2,
      cancelAtPeriodEnd: false,
    }))
    expect(calls[0][4]).toBe(NOW)

    expect(calls[1][2]).toBe('trial:u3:2026-12-31:ending')
    expect(calls[1][3]).toEqual(expect.objectContaining({ reason: 'trial_ending', planName: '团队版' }))
    expect(calls[2][2]).toBe('trial:u4:2026-12-29:expired')
    expect(calls[2][3]).toEqual(expect.objectContaining({ reason: 'trial_expired' }))
    expect(calls[3][2]).toBe('payment_failed:billing-alert:u5:sub_1:2026-12-30')
    expect(calls[3][3]).toEqual(expect.objectContaining({
      reason: 'payment_failed',
      subscriptionId: 'sub_1',
      amount: 99,
    }))
    expect(calls[3][0]).toBe('u5')
  })

  it('skips users without a billing_reminder subscription', async () => {
    mocks.listSubscriptionReminders.mockResolvedValue([
      {
        id: 'reminder-1',
        userId: 'u1',
        planId: 'pro',
        status: 'active',
        isTrial: false,
        daysLeft: 2,
        currentPeriodEnd: '2027-01-01T00:00:00.000Z',
      },
    ])
    mocks.hasSubscribedPushChannel.mockResolvedValue(false)

    const result = await notifyBillingLifecyclePushes(NOW)

    expect(result).toEqual({ scanned: 1, attempted: 0, delivered: 0, failed: 0, skipped: 1 })
    expect(mocks.dispatchUserPush).not.toHaveBeenCalled()
  })

  it('ignores trial rows returned by subscription reminders', async () => {
    mocks.listSubscriptionReminders.mockResolvedValue([
      {
        id: 'reminder-trial',
        userId: 'u2',
        planId: 'pro',
        status: 'trialing',
        isTrial: true,
        daysLeft: 1,
        currentPeriodEnd: '2026-12-31T00:00:00.000Z',
      },
    ])

    const result = await notifyBillingLifecyclePushes(NOW)

    expect(result).toEqual({ scanned: 0, attempted: 0, delivered: 0, failed: 0, skipped: 0 })
    expect(mocks.dispatchUserPush).not.toHaveBeenCalled()
  })

  it('uses a distinct dedupe key and reason when auto-renew is turned off', async () => {
    mocks.listSubscriptionReminders.mockResolvedValue([
      {
        id: 'reminder-canceling',
        userId: 'u1',
        planId: 'pro',
        status: 'active',
        isTrial: false,
        cancelAtPeriodEnd: true,
        daysLeft: 2,
        currentPeriodEnd: '2027-01-01T00:00:00.000Z',
      },
    ])

    const result = await notifyBillingLifecyclePushes(NOW)

    expect(result).toEqual({ scanned: 1, attempted: 1, delivered: 1, failed: 0, skipped: 0 })
    const [userId, event, dedupeKey, payload] = mocks.dispatchUserPush.mock.calls[0]
    expect(userId).toBe('u1')
    expect(event).toBe('billing_reminder')
    expect(dedupeKey).toBe('renewal:u1:2027-01-01:canceling')
    expect(payload).toEqual(expect.objectContaining({
      reason: 'subscription_canceling',
      cancelAtPeriodEnd: true,
    }))
  })

  it('returns empty result when scanning throws', async () => {
    mocks.listSubscriptionReminders.mockRejectedValue(new Error('db down'))
    mocks.listTrialConversionAlerts.mockRejectedValue(new Error('db down'))
    mocks.listAllOpenBillingAlerts.mockRejectedValue(new Error('db down'))

    const result = await notifyBillingLifecyclePushes(NOW)

    expect(result).toEqual({ scanned: 0, attempted: 0, delivered: 0, failed: 0, skipped: 0 })
  })
})
