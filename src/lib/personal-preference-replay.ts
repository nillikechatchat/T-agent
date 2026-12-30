import { db } from '@/lib/db'
import {
  evaluatePersonalPreferenceReplayWithMoonBit,
  type MoonBitPreferenceReplayRecommendation,
  type MoonBitPreferenceReplayVerdict,
} from '@/lib/constraint/moonbit-runtime'
import type { DailyPlanDensity } from '@/lib/personal-daily-plan-prefs'
import {
  buildPersonalPreferenceMemory,
  type PersonalPreferenceMemory,
} from '@/lib/personal-preference-memory'

export type PreferenceReplayPolicyKind = 'density' | 'focus'

export interface PreferenceReplayDay {
  dateKey: string
  density: DailyPlanDensity
  focusMinutes: number | null
  done: boolean
  shadowDensity: DailyPlanDensity | null
  shadowFocusMinutes: number | null
  shadowDiverged: boolean | null
}

export interface PreferenceReplayEntry {
  kind: PreferenceReplayPolicyKind
  label: string
  candidate: string
  candidateLabel: string
  totalJudgedDays: number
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

export interface PreferenceShadowStats {
  runs: number
  judged: number
  agreement: number
  diverged: number
  agreementRate: number
}

export interface PreferenceReplayReport {
  generatedAt: string
  windowDays: number
  totalJudgedDays: number
  replays: PreferenceReplayEntry[]
  shadow: PreferenceShadowStats
  summary: string
}

export interface PreferenceReplayOptions {
  now?: Date
  windowDays?: number
  memory?: PersonalPreferenceMemory | null
  rows?: Array<{ metadata: string; updatedAt?: Date | string; status?: string }>
}

interface RawBucket {
  done: number
  total: number
}

const DENSITY_LABELS: Record<DailyPlanDensity, string> = {
  concise: '精简',
  standard: '标准',
  detailed: '详细',
}

const DENSITY_ORDER: DailyPlanDensity[] = ['concise', 'standard', 'detailed']

function localDateKey(date: Date): string {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')
}

function readRecord(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw || '{}')
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : {}
  } catch {
    return {}
  }
}

function isDensity(value: unknown): value is DailyPlanDensity {
  return value === 'concise' || value === 'standard' || value === 'detailed'
}

function parseReplayDay(
  metadata: string,
  status: string | undefined,
  windowStartKey: string
): PreferenceReplayDay | null {
  const meta = readRecord(metadata)
  const dateKey = typeof meta.dateKey === 'string' ? meta.dateKey : ''
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || dateKey < windowStartKey) return null
  const feedback = meta.dailyPlanFeedback && typeof meta.dailyPlanFeedback === 'object'
    ? meta.dailyPlanFeedback as Record<string, unknown>
    : null
  const action = feedback?.action === 'done' || feedback?.action === 'skip'
    ? feedback.action
    : status === 'done'
      ? 'done'
      : status === 'archived'
        ? 'skip'
        : null
  if (!action) return null
  const shadow = meta.preferenceShadow && typeof meta.preferenceShadow === 'object'
    ? meta.preferenceShadow as Record<string, unknown>
    : null
  return {
    dateKey,
    density: isDensity(meta.density) ? meta.density : 'standard',
    focusMinutes: typeof meta.focusMinutes === 'number' && Number.isFinite(meta.focusMinutes)
      ? Math.round(meta.focusMinutes)
      : null,
    done: action === 'done',
    shadowDensity: isDensity(shadow?.policyDensity) ? shadow.policyDensity : null,
    shadowFocusMinutes: typeof shadow?.policyFocusMinutes === 'number'
      && Number.isFinite(shadow.policyFocusMinutes)
      ? Math.round(shadow.policyFocusMinutes)
      : null,
    shadowDiverged: typeof shadow?.diverged === 'boolean' ? shadow.diverged : null,
  }
}

function bucketKey(day: PreferenceReplayDay, kind: PreferenceReplayPolicyKind): string | null {
  if (kind === 'density') return day.density
  return day.focusMinutes === null ? null : String(day.focusMinutes)
}

function buildBuckets(
  days: PreferenceReplayDay[],
  kind: PreferenceReplayPolicyKind
): Map<string, RawBucket> {
  const buckets = new Map<string, RawBucket>()
  for (const day of days) {
    const key = bucketKey(day, kind)
    if (key === null) continue
    const bucket = buckets.get(key) ?? { done: 0, total: 0 }
    bucket.total += 1
    if (day.done) bucket.done += 1
    buckets.set(key, bucket)
  }
  return buckets
}

function pickBestBucket(
  buckets: Map<string, RawBucket>,
  kind: PreferenceReplayPolicyKind
): { key: string; bucket: RawBucket } | null {
  const eligible = Array.from(buckets.entries())
    .filter(([, bucket]) => bucket.total >= 2)
    .sort(([leftKey, left], [rightKey, right]) => {
      const cross = left.done * right.total - right.done * left.total
      if (cross !== 0) return -cross
      if (left.total !== right.total) return right.total - left.total
      if (kind === 'density') {
        return DENSITY_ORDER.indexOf(leftKey as DailyPlanDensity)
          - DENSITY_ORDER.indexOf(rightKey as DailyPlanDensity)
      }
      return Number(leftKey) - Number(rightKey)
    })
  if (eligible.length === 0) return null
  const [key, bucket] = eligible[0]
  return { key, bucket }
}

function isCandidateDominant(
  buckets: Map<string, RawBucket>,
  candidateKey: string,
  candidateBucket: RawBucket
): boolean {
  for (const [key, bucket] of buckets) {
    if (key === candidateKey || bucket.total < 2) continue
    const otherCross = bucket.done * candidateBucket.total
    const candidateCross = candidateBucket.done * bucket.total
    if (otherCross > candidateCross) return false
    if (otherCross === candidateCross && bucket.total > candidateBucket.total) return false
  }
  return true
}

function signed(value: number): string {
  return value > 0 ? `+${value}` : String(value)
}

function buildReplayEntry(
  kind: PreferenceReplayPolicyKind,
  candidate: string,
  days: PreferenceReplayDay[]
): PreferenceReplayEntry | null {
  const dimensionDays = kind === 'focus'
    ? days.filter((day) => day.focusMinutes !== null)
    : days
  if (dimensionDays.length === 0) return null
  const priorBuckets = new Map<string, RawBucket>()
  const policyScores: number[] = []
  const baselineScores: number[] = []
  let matchedDays = 0
  let mismatchDays = 0
  for (const day of dimensionDays) {
    const candidatePrior = priorBuckets.get(candidate)
    if (candidatePrior && candidatePrior.total >= 2 && isCandidateDominant(
      priorBuckets,
      candidate,
      candidatePrior
    )) {
      const actualKey = bucketKey(day, kind)
      const baselineScore = day.done ? 100 : 0
      const matched = actualKey === candidate
      const priorRate = Math.round((candidatePrior.done / candidatePrior.total) * 100)
      policyScores.push(matched ? baselineScore : priorRate)
      baselineScores.push(baselineScore)
      if (matched) matchedDays += 1
      else mismatchDays += 1
    }
    const actualKey = bucketKey(day, kind)
    if (actualKey === null) continue
    const bucket = priorBuckets.get(actualKey) ?? { done: 0, total: 0 }
    bucket.total += 1
    if (day.done) bucket.done += 1
    priorBuckets.set(actualKey, bucket)
  }
  const evaluation = evaluatePersonalPreferenceReplayWithMoonBit({
    policyKind: kind,
    policyScores,
    baselineScores,
    matchedDays,
    mismatchDays,
  })
  const totalJudgedDays = dimensionDays.length
  const coverage = totalJudgedDays === 0
    ? 0
    : Math.round((evaluation.judgedDays / totalJudgedDays) * 100)
  const label = kind === 'density' ? '计划密度' : '专注时长'
  const candidateLabel = kind === 'density'
    ? DENSITY_LABELS[candidate as DailyPlanDensity] ?? candidate
    : `${candidate} 分钟`
  const interval = `95% 区间 ${signed(evaluation.lowerBound)}..${signed(evaluation.upperBound)}`
  let statement = ''
  if (evaluation.verdict === 'insufficient' && evaluation.reasonCode === 'insufficient_contrast') {
    statement = `离线回放一致 ${evaluation.matchedDays} 天、不一致 ${evaluation.mismatchDays} 天，缺少反事实对比，暂不能验证「${candidateLabel}」`
  } else if (evaluation.verdict === 'insufficient') {
    statement = `离线回放可用判定日 ${evaluation.judgedDays} 天（覆盖 ${coverage}%），样本不足，暂不能验证「${candidateLabel}」`
  } else if (evaluation.verdict === 'promising') {
    statement = `离线回放 ${evaluation.judgedDays} 个判定日（覆盖 ${coverage}%）：按「${candidateLabel}」估计完成率 ${evaluation.policyEstimatedRate}%，实际 ${evaluation.baselineActualRate}%，提升 ${signed(evaluation.uplift)} 个百分点（${interval}），建议继续推荐`
  } else if (evaluation.verdict === 'not_beneficial') {
    statement = `离线回放 ${evaluation.judgedDays} 个判定日（覆盖 ${coverage}%）：按「${candidateLabel}」估计完成率 ${evaluation.policyEstimatedRate}%，实际 ${evaluation.baselineActualRate}%，变化 ${signed(evaluation.uplift)} 个百分点（${interval}），未显示收益，暂不建议自动调整`
  } else {
    statement = `离线回放 ${evaluation.judgedDays} 个判定日（覆盖 ${coverage}%）：估计完成率 ${evaluation.policyEstimatedRate}%，实际 ${evaluation.baselineActualRate}%，变化 ${signed(evaluation.uplift)} 个百分点（${interval}），证据尚不确定，建议先澄清或继续观察`
  }
  return {
    kind,
    label,
    candidate,
    candidateLabel,
    totalJudgedDays,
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
}

/**
 * 对偏好建议做无前视泄漏的走步式离线回放：每天的候选策略只能看到更早的反馈，
 * 一致日直接使用实际结果，不一致日用更早的候选桶完成率做直接法插补，
 * 再由 MoonBit 计算配对差分的 95% 区间并给出自主度门控建议。
 */
export async function buildPersonalPreferenceReplay(
  agentId: string,
  options: PreferenceReplayOptions = {}
): Promise<PreferenceReplayReport> {
  const now = options.now ?? new Date()
  const windowDays = Math.min(90, Math.max(1, Math.floor(options.windowDays ?? 30)))
  const windowStartKey = localDateKey(new Date(now.getTime() - windowDays * 86_400_000))
  const rows = options.rows ?? await db.personalInboxItem.findMany({
    where: {
      agentId,
      source: 'manual',
      externalId: { startsWith: 'daily-plan:' },
      status: { in: ['done', 'archived'] },
    },
    orderBy: { updatedAt: 'desc' },
    take: 60,
    select: { metadata: true, status: true, updatedAt: true },
  }).catch(() => [] as Array<{ metadata: string; status: string; updatedAt: Date }>)

  const dayByDateKey = new Map<string, PreferenceReplayDay>()
  for (const row of rows) {
    const day = parseReplayDay(row.metadata, row.status, windowStartKey)
    if (day && !dayByDateKey.has(day.dateKey)) dayByDateKey.set(day.dateKey, day)
  }
  const days = Array.from(dayByDateKey.values())
    .sort((left, right) => left.dateKey.localeCompare(right.dateKey))
  const memory = options.memory !== undefined
    ? options.memory
    : await buildPersonalPreferenceMemory(agentId, { now, windowDays }).catch(() => null)

  const bestDensity = pickBestBucket(buildBuckets(days, 'density'), 'density')
  const bestFocus = pickBestBucket(buildBuckets(days, 'focus'), 'focus')
  const memoryDensity = memory?.signals.find(
    (signal) => (
      signal.kind === 'plan_density'
      && signal.status === 'positive'
      && signal.suggestion?.density
    )
  )?.suggestion?.density
  const memoryFocus = memory?.signals.find(
    (signal) => (
      signal.kind === 'plan_focus'
      && signal.status === 'positive'
      && typeof signal.suggestion?.focusMinutes === 'number'
    )
  )?.suggestion?.focusMinutes
  const densityCandidate = memoryDensity ?? bestDensity?.key ?? null
  const focusCandidate = memoryFocus !== undefined && memoryFocus !== null
    ? String(memoryFocus)
    : bestFocus?.key ?? null

  const replays: PreferenceReplayEntry[] = []
  if (densityCandidate) {
    const entry = buildReplayEntry('density', densityCandidate, days)
    if (entry) replays.push(entry)
  }
  if (focusCandidate) {
    const entry = buildReplayEntry('focus', focusCandidate, days)
    if (entry) replays.push(entry)
  }

  const shadowRows = days.filter((day) => (
    day.shadowDensity !== null
    || day.shadowFocusMinutes !== null
    || day.shadowDiverged !== null
  ))
  const shadowAgreement = shadowRows.filter((day) => day.shadowDiverged === false).length
  const shadowDiverged = shadowRows.filter((day) => day.shadowDiverged === true).length
  const shadow: PreferenceShadowStats = {
    runs: shadowRows.length,
    judged: shadowRows.length,
    agreement: shadowAgreement,
    diverged: shadowDiverged,
    agreementRate: shadowRows.length === 0
      ? 0
      : Math.round((shadowAgreement / shadowRows.length) * 100),
  }
  const promising = replays.filter((entry) => entry.verdict === 'promising').length
  const held = replays.filter((entry) => entry.recommendation === 'hold').length
  const summary = days.length === 0
    ? '暂无已完成或跳过的每日计划反馈，离线回放与影子执行仍在等待样本'
    : `离线回放覆盖 ${replays.length} 个偏好维度：${promising} 项显示正向收益，${held} 项未显示收益；影子执行 ${shadow.runs} 次，一致率 ${shadow.agreementRate}%`
  return {
    generatedAt: now.toISOString(),
    windowDays,
    totalJudgedDays: days.length,
    replays,
    shadow,
    summary,
  }
}
