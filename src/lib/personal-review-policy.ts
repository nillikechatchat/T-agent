export interface ReviewDeliveryPolicy {
  cadenceWeeks: number
  priority: 'high' | 'medium' | 'low'
  reason: string
}

export const LOW_FREQUENCY_PATTERN = /太频繁|别每周|减少频率|降低频率|少一点|太多|不用每周|隔周/

/**
 * 根据最近反馈决定周复盘投递频率与基础优先级。
 * 连续负反馈会降频降优先级，连续正向反馈保持每周投递。
 */
export function resolveReviewDeliveryPolicy(
  recentFeedback: Array<{ reviewDateKey: string; helpfull: boolean; note: string }>
): ReviewDeliveryPolicy {
  const negativeCount = recentFeedback.filter((item) => !item.helpfull).length
  const latestNote = recentFeedback[0]?.note || ''
  if (negativeCount >= 2 || LOW_FREQUENCY_PATTERN.test(latestNote)) {
    return { cadenceWeeks: 2, priority: 'low', reason: '连续负反馈或明确要求降频，改为隔周投递并降低优先级' }
  }
  if (negativeCount === 1) {
    return { cadenceWeeks: 2, priority: 'low', reason: '上次复盘帮助有限，改为隔周投递并降低优先级' }
  }
  if (recentFeedback.length >= 2 && recentFeedback.every((item) => item.helpfull)) {
    return { cadenceWeeks: 1, priority: 'high', reason: '连续正向反馈，保持每周投递' }
  }
  return { cadenceWeeks: 1, priority: 'medium', reason: '默认每周投递' }
}

export function isoWeekNumber(date: Date): number {
  const target = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()))
  const dayNumber = target.getUTCDay() || 7
  target.setUTCDate(target.getUTCDate() + 4 - dayNumber)
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1))
  return Math.ceil(((target.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7)
}
