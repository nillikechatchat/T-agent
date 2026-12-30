import { db } from '@/lib/db'
import {
  evaluatePersonalPreferenceReplayWithMoonBit,
  selectPersonalReminderCadenceGateWithMoonBit,
  type MoonBitPreferenceReplayRecommendation,
  type MoonBitPreferenceReplayVerdict,
  type MoonBitReminderCadenceGateDecision,
} from '@/lib/constraint/moonbit-runtime'
import {
  isoWeekNumber,
  resolveReviewDeliveryPolicy,
  type ReviewDeliveryPolicy,
} from '@/lib/personal-review-policy'

export interface ReminderReplayEntry {
  kind: 'reminder_cadence'
  label: string
  candidate: string
  candidateLabel: string
  totalReviews: number
  coverage: number
  judgedDays: number
  matchedDays: number
  mismatchDays: number
  policyEstimatedRate: number
  baselineActualRate: number
  uplift: number
  lowerBound: number
  upperBound: number
  verdict: MoonBitPreferenceReplayVerdict
  reasonCode: string
  recommendation: MoonBitPreferenceReplayRecommendation
  confidence: number
  statement: string
}

export interface ReminderReplayReport {
  generatedAt: string
  windowDays: number
  totalReviews: number
  totalFeedback: number
  replays: ReminderReplayEntry[]
  summary: string
}

export interface ReminderReplayRow {
  externalId: string | null
  status?: string
  updatedAt?: Date | string
}

export interface ReminderReplayFeedbackRow {
  reviewDateKey: string
  helpfull: boolean
  note?: string
}

export interface ReminderReplayOptions {
  now?: Date
  windowDays?: number
  rows?: ReminderReplayRow[]
  feedback?: ReminderReplayFeedbackRow[]
}

const WEEKLY_REVIEW_PREFIX = 'weekly-review:'
const DEFAULT_WINDOW_DAYS = 180
const MIN_PRIOR_FEEDBACK = 5
const SKIPPED_WEEK_SCORE = 50

function localDateKey(date: Date): string {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')
}

function dateFromKey(dateKey: string): Date {
  const [year, month, day] = dateKey.split('-').map(Number)
  return new Date(year, (month || 1) - 1, day || 1)
}

function parseReviewDateKey(externalId: string | null): string | null {
  if (typeof externalId !== 'string' || !externalId.startsWith(WEEKLY_REVIEW_PREFIX)) return null
  const key = externalId.slice(WEEKLY_REVIEW_PREFIX.length).slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(key) ? key : null
}

function signed(value: number): string {
  return value > 0 ? `+${value}` : String(value)
}

/**
 * 对周复盘投递频率做无前视泄漏的走步式离线回放：
 * 候选策略（按反馈降频隔周）只使用严格早于该周的历史反馈模拟是否跳过投递；
 * 跳过周的候选得分为中性 50，每周投递（基线）使用真实反馈得分（有帮助 100 / 无用 0），
 * 再由 MoonBit 配对差分给出是否支持降频的结论，用于门控自动降频。
 */
export async function buildPersonalReminderReplay(
  agentId: string,
  options: ReminderReplayOptions = {}
): Promise<ReminderReplayReport> {
  const now = options.now ?? new Date()
  const windowDays = Math.min(
    365,
    Math.max(28, Math.floor(options.windowDays ?? DEFAULT_WINDOW_DAYS))
  )
  const windowStartKey = localDateKey(new Date(now.getTime() - windowDays * 86_400_000))
  const rows = options.rows ?? await db.personalInboxItem.findMany({
    where: {
      agentId,
      source: 'manual',
      externalId: { startsWith: WEEKLY_REVIEW_PREFIX },
    },
    orderBy: { updatedAt: 'desc' },
    take: 120,
    select: { externalId: true },
  }).catch(() => [] as ReminderReplayRow[])
  const feedbackRows = options.feedback ?? await db.personalReviewFeedback.findMany({
    where: { agentId, reviewDateKey: { gte: windowStartKey } },
    orderBy: { reviewDateKey: 'asc' },
    take: 160,
    select: { reviewDateKey: true, helpfull: true, note: true },
  }).catch(() => [] as ReminderReplayFeedbackRow[])

  const reviews: string[] = []
  const seenReviewKeys = new Set<string>()
  for (const row of rows) {
    const dateKey = parseReviewDateKey(row.externalId)
    if (!dateKey || dateKey < windowStartKey || seenReviewKeys.has(dateKey)) continue
    seenReviewKeys.add(dateKey)
    reviews.push(dateKey)
  }
  reviews.sort((left, right) => left.localeCompare(right))

  const feedbackByKey = new Map<string, { helpfull: boolean; note: string }>()
  for (const row of feedbackRows) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(row.reviewDateKey)) continue
    if (row.reviewDateKey < windowStartKey) continue
    feedbackByKey.set(row.reviewDateKey, {
      helpfull: row.helpfull === true,
      note: typeof row.note === 'string' ? row.note : '',
    })
  }
  const orderedFeedbackKeys = Array.from(feedbackByKey.keys()).sort()

  const policyScores: number[] = []
  const baselineScores: number[] = []
  let matchedDays = 0
  let mismatchDays = 0
  for (const reviewDateKey of reviews) {
    const actual = feedbackByKey.get(reviewDateKey)
    if (!actual) continue
    const priorFeedback = orderedFeedbackKeys
      .filter((key) => key < reviewDateKey)
      .slice(-MIN_PRIOR_FEEDBACK)
      .reverse()
      .map((key) => ({
        reviewDateKey: key,
        helpfull: feedbackByKey.get(key)?.helpfull === true,
        note: feedbackByKey.get(key)?.note ?? '',
      }))
    const requested = resolveReviewDeliveryPolicy(priorFeedback)
    const wouldSkip = requested.cadenceWeeks > 1
      && isoWeekNumber(dateFromKey(reviewDateKey)) % requested.cadenceWeeks !== 0
    const baseline = actual.helpfull ? 100 : 0
    baselineScores.push(baseline)
    if (wouldSkip) {
      policyScores.push(SKIPPED_WEEK_SCORE)
      mismatchDays += 1
    } else {
      policyScores.push(baseline)
      matchedDays += 1
    }
  }

  if (baselineScores.length === 0) {
    return {
      generatedAt: now.toISOString(),
      windowDays,
      totalReviews: reviews.length,
      totalFeedback: feedbackByKey.size,
      replays: [],
      summary: '暂无周复盘反馈，提醒频率离线回放在等待样本',
    }
  }

  const evaluation = evaluatePersonalPreferenceReplayWithMoonBit({
    policyKind: 'reminder_cadence',
    policyScores,
    baselineScores,
    matchedDays,
    mismatchDays,
  })
  const coverage = reviews.length === 0
    ? 0
    : Math.round((evaluation.judgedDays / reviews.length) * 100)
  const interval = `95% 区间 ${signed(evaluation.lowerBound)}..${signed(evaluation.upperBound)}`
  let statement = ''
  if (evaluation.verdict === 'insufficient' && evaluation.reasonCode === 'insufficient_contrast') {
    statement = `提醒频率回放判定 ${evaluation.judgedDays} 周（覆盖 ${coverage}%），一致 ${evaluation.matchedDays} 周、不一致 ${evaluation.mismatchDays} 周，缺少降频对照，暂沿用反馈启发式决定周复盘频率`
  } else if (evaluation.verdict === 'insufficient') {
    statement = `提醒频率回放判定 ${evaluation.judgedDays} 周（覆盖 ${coverage}%），样本不足，暂沿用反馈启发式决定周复盘频率`
  } else if (evaluation.verdict === 'promising') {
    statement = `提醒频率回放判定 ${evaluation.judgedDays} 周（覆盖 ${coverage}%）：降频体验分 ${evaluation.policyEstimatedRate}，每周投递 ${evaluation.baselineActualRate}，提升 ${signed(evaluation.uplift)}（${interval}），支持在负反馈后降频`
  } else if (evaluation.verdict === 'not_beneficial') {
    statement = `提醒频率回放判定 ${evaluation.judgedDays} 周（覆盖 ${coverage}%）：降频体验分 ${evaluation.policyEstimatedRate}，每周投递 ${evaluation.baselineActualRate}，变化 ${signed(evaluation.uplift)}（${interval}），降频未显示收益，建议保持每周投递`
  } else {
    statement = `提醒频率回放判定 ${evaluation.judgedDays} 周（覆盖 ${coverage}%）：降频体验分 ${evaluation.policyEstimatedRate}，每周投递 ${evaluation.baselineActualRate}，变化 ${signed(evaluation.uplift)}（${interval}），证据尚不确定，暂沿用反馈启发式决定周复盘频率`
  }

  const entry: ReminderReplayEntry = {
    kind: 'reminder_cadence',
    label: '提醒频率',
    candidate: 'feedback_cadence',
    candidateLabel: '反馈驱动降频（隔周）',
    totalReviews: reviews.length,
    coverage,
    judgedDays: evaluation.judgedDays,
    matchedDays: evaluation.matchedDays,
    mismatchDays: evaluation.mismatchDays,
    policyEstimatedRate: evaluation.policyEstimatedRate,
    baselineActualRate: evaluation.baselineActualRate,
    uplift: evaluation.uplift,
    lowerBound: evaluation.lowerBound,
    upperBound: evaluation.upperBound,
    verdict: evaluation.verdict,
    reasonCode: evaluation.reasonCode,
    recommendation: evaluation.recommendation,
    confidence: evaluation.confidence,
    statement,
  }
  const verdictLabel = evaluation.verdict === 'not_beneficial'
    ? '降频未显示收益，建议保持每周投递'
    : evaluation.verdict === 'promising'
      ? '降频显示正向体验，支持隔周投递'
      : evaluation.verdict === 'inconclusive'
        ? '证据尚不确定，沿用反馈启发式'
        : '样本不足，沿用反馈启发式'
  return {
    generatedAt: now.toISOString(),
    windowDays,
    totalReviews: reviews.length,
    totalFeedback: feedbackByKey.size,
    replays: [entry],
    summary: `提醒频率离线回放判定 ${evaluation.judgedDays} 周（覆盖 ${coverage}%）：${verdictLabel}（置信度 ${evaluation.confidence}%）`,
  }
}

/**
 * 用提醒频率回放门控反馈启发式的降频决策：
 * 回放为 hold 时保持每周投递；显式“太频繁/降低频率”备注仍尊重用户意图。
 */
export function resolveReminderCadenceGate(input: {
  policy: ReviewDeliveryPolicy
  replay: ReminderReplayReport | null
  lowFrequencyNote: boolean
}): { decision: MoonBitReminderCadenceGateDecision; policy: ReviewDeliveryPolicy } {
  const entry = input.replay?.replays[0] ?? null
  let decision: MoonBitReminderCadenceGateDecision
  try {
    decision = selectPersonalReminderCadenceGateWithMoonBit({
      replayVerdict: entry?.verdict ?? 'insufficient',
      replayConfidence: entry?.confidence ?? 0,
      judgedDays: entry?.judgedDays ?? 0,
      matchedDays: entry?.matchedDays ?? 0,
      mismatchDays: entry?.mismatchDays ?? 0,
      requestedCadenceWeeks: input.policy.cadenceWeeks,
      lowFrequencyNote: input.lowFrequencyNote,
    })
  } catch {
    decision = {
      cadenceWeeks: input.policy.cadenceWeeks,
      gate: 'allow',
      reasonCode: 'gate_unavailable',
      confidence: 0,
      reduced: input.policy.cadenceWeeks > 1,
    }
  }
  const reason = decision.gate === 'block' || decision.gate === 'confirm'
    ? `离线回放显示降频未显示收益，保持每周投递（${decision.reasonCode}）`
    : decision.reasonCode === 'replay_support'
      ? '离线回放支持在负反馈后降频（隔周投递）'
      : input.policy.reason
  return {
    decision,
    policy: {
      cadenceWeeks: decision.cadenceWeeks,
      priority: input.policy.priority,
      reason,
    },
  }
}
