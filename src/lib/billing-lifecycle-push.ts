// 订阅生命周期外部触达：续费到期、试用结束、续费扣款失败。
// 复用用户已配置的 Personal 推送通道（event = billing_reminder），
// 按 event+dedupeKey 幂等去重，失败仅进入通道重试队列，不影响主流程。
// ====================================================

import { getBillingPlans } from '@/lib/billing'
import {
  listAllOpenBillingAlerts,
  listSubscriptionReminders,
  listTrialConversionAlerts,
} from '@/lib/payments'
import { dispatchUserPush, hasSubscribedPushChannel } from '@/lib/personal-push'

export const BILLING_REMINDER_EVENT = 'billing_reminder' as const
export const BILLING_RENEWAL_REMIND_DAYS = 7
export const BILLING_TRIAL_REMIND_DAYS = 3

export interface BillingLifecyclePushResult {
  scanned: number
  attempted: number
  delivered: number
  failed: number
  skipped: number
}

function emptyResult(): BillingLifecyclePushResult {
  return { scanned: 0, attempted: 0, delivered: 0, failed: 0, skipped: 0 }
}

/**
 * 扫描即将到期 / 已到期的订阅与试用，以及未恢复的扣款失败告警，
 * 对订阅了 billing_reminder 事件的用户推送外部通知。
 */
export async function notifyBillingLifecyclePushes(
  now: Date = new Date()
): Promise<BillingLifecyclePushResult> {
  const result = emptyResult()
  try {
    const [reminders, trialAlerts, billingAlerts] = await Promise.all([
      listSubscriptionReminders(now, BILLING_RENEWAL_REMIND_DAYS).catch(() => []),
      listTrialConversionAlerts(now, BILLING_TRIAL_REMIND_DAYS).catch(() => []),
      listAllOpenBillingAlerts().catch(() => []),
    ])
    if (reminders.length === 0 && trialAlerts.length === 0 && billingAlerts.length === 0) {
      return result
    }
    const planNames = new Map(getBillingPlans().map((plan) => [plan.id, plan.name]))
    const subscribed = new Map<string, boolean>()
    const isSubscribed = async (userId: string): Promise<boolean> => {
      const cached = subscribed.get(userId)
      if (cached !== undefined) return cached
      const value = await hasSubscribedPushChannel(userId, BILLING_REMINDER_EVENT).catch(() => false)
      subscribed.set(userId, value)
      return value
    }
    const dispatch = async (
      userId: string,
      dedupeKey: string,
      payload: Record<string, unknown>
    ): Promise<void> => {
      result.scanned += 1
      if (!userId || !(await isSubscribed(userId))) {
        result.skipped += 1
        return
      }
      result.attempted += 1
      const outcome = await dispatchUserPush(
        userId,
        BILLING_REMINDER_EVENT,
        dedupeKey,
        { kind: BILLING_REMINDER_EVENT, ...payload },
        now
      ).catch(() => ({ delivered: 0, failed: 0, skipped: 0 }))
      result.delivered += outcome.delivered
      result.failed += outcome.failed
      result.skipped += outcome.skipped
    }

    for (const reminder of reminders) {
      if (reminder.isTrial) continue
      const periodDay = reminder.currentPeriodEnd.slice(0, 10)
      const canceling = reminder.cancelAtPeriodEnd === true
      await dispatch(
        reminder.userId,
        `renewal:${reminder.userId}:${periodDay}:${canceling ? 'canceling' : 'active'}`,
        {
          reason: canceling ? 'subscription_canceling' : 'subscription_renewal',
          planId: reminder.planId,
          planName: planNames.get(reminder.planId) ?? reminder.planId,
          daysLeft: reminder.daysLeft,
          currentPeriodEnd: reminder.currentPeriodEnd,
          cancelAtPeriodEnd: canceling,
        }
      )
    }

    for (const alert of trialAlerts) {
      const endDay = alert.trialEndsAt.slice(0, 10)
      await dispatch(alert.userId, `trial:${alert.userId}:${endDay}:${alert.isExpired ? 'expired' : 'ending'}`, {
        reason: alert.isExpired ? 'trial_expired' : 'trial_ending',
        planId: alert.planId,
        planName: planNames.get(alert.planId) ?? alert.planId,
        daysLeft: alert.daysLeft,
        trialEndsAt: alert.trialEndsAt,
      })
    }

    for (const alert of billingAlerts) {
      const updatedDay = alert.updatedAt.slice(0, 10)
      await dispatch(alert.userId, `payment_failed:${alert.id}:${updatedDay}`, {
        reason: 'payment_failed',
        subscriptionId: alert.subscriptionId,
        invoiceId: alert.invoiceId,
        amount: alert.amount,
        message: alert.message,
      })
    }
    return result
  } catch {
    return result
  }
}
