import { db } from '@/lib/db'
import {
  evaluatePersonalPreferenceReplayWithMoonBit,
  selectPersonalGoalAdvanceGateWithMoonBit,
  type MoonBitGoalAdvanceGate,
  type MoonBitPreferenceReplayRecommendation,
  type MoonBitPreferenceReplayVerdict,
} from '@/lib/constraint/moonbit-runtime'

export interface GoalReplayRow {
  goalId: string
  goalTitle: string
  stepTitle: string
  status: string
  startedAt: Date | string | null
}

export interface GoalReplayEntry {
  goalId: string
  goalTitle: string
  totalAttempts: number
  judgedAttempts: number
  coverage: number
  completedAttempts: number
  failedAttempts: number
  successRate: number
  matchedAttempts: number
  mismatchAttempts: number
  /** 离线回放在判定样本上的自动推进实际成功率 */
  policyEstimatedRate: number
  /** 直接法插补的证据门控估计成功率 */
  gatedEstimatedRate: number
  uplift: number
  lowerBound: number
  upperBound: number
  verdict: MoonBitPreferenceReplayVerdict
  reasonCode: string
  recommendation: MoonBitPreferenceReplayRecommendation
  confidence: number
  gate: MoonBitGoalAdvanceGate
  gateReasonCode: string
  gateConfidence: number
  suppressed: boolean
  recentFailureStreak: number
  statement: string
}

export interface GoalReplayReport {
  generatedAt: string
  windowDays: number
  totalGoals: number
  replays: GoalReplayEntry[]
  summary: string
}

export interface GoalReplayOptions {
  now?: Date
  windowDays?: number
  rows?: GoalReplayRow[]
}

interface GoalAttempt {
  stepTitle: string
  completed: boolean
  at: number
}

const DEFAULT_WINDOW_DAYS = 90
const MIN_PRIOR_ATTEMPTS = 2
const SUPPORT_PRIOR_RATE = 50

function clampWindowDays(value: number | undefined): number {
  return Math.min(365, Math.max(7, Math.floor(value ?? DEFAULT_WINDOW_DAYS)))
}

function signed(value: number): string {
  return value > 0 ? `+${value}` : String(value)
}

function toTimestamp(value: Date | string | null): number {
  if (!value) return Number.NaN
  const time = value instanceof Date ? value.getTime() : new Date(value).getTime()
  return Number.isFinite(time) ? time : Number.NaN
}

function buildAttemptsByGoal(
  rows: GoalReplayRow[],
  windowStart: number
): Map<string, { goalTitle: string; attempts: GoalAttempt[] }> {
  const byGoal = new Map<string, { goalTitle: string; attempts: GoalAttempt[] }>()
  for (const row of rows) {
    if (row.status !== 'completed' && row.status !== 'failed') continue
    const at = toTimestamp(row.startedAt)
    if (!Number.isFinite(at) || at < windowStart) continue
    const bucket = byGoal.get(row.goalId) ?? {
      goalTitle: row.goalTitle || '未命名目标',
      attempts: [],
    }
    if (!bucket.goalTitle && row.goalTitle) bucket.goalTitle = row.goalTitle
    bucket.attempts.push({
      stepTitle: row.stepTitle,
      completed: row.status === 'completed',
      at,
    })
    byGoal.set(row.goalId, bucket)
  }
  return byGoal
}

function buildGoalReplayEntry(
  goalId: string,
  goalTitle: string,
  attempts: GoalAttempt[]
): GoalReplayEntry {
  const ordered = [...attempts].sort((left, right) => (
    left.at - right.at || left.stepTitle.localeCompare(right.stepTitle)
  ))
  const policyScores: number[] = []
  const baselineScores: number[] = []
  let matchedAttempts = 0
  let mismatchAttempts = 0
  let priorTotal = 0
  let priorCompleted = 0
  for (const attempt of ordered) {
    const actual = attempt.completed ? 100 : 0
    if (priorTotal >= MIN_PRIOR_ATTEMPTS) {
      const priorRate = Math.round((priorCompleted / priorTotal) * 100)
      if (priorRate >= SUPPORT_PRIOR_RATE) {
        policyScores.push(actual)
        baselineScores.push(actual)
        matchedAttempts += 1
      } else {
        policyScores.push(actual)
        baselineScores.push(priorRate)
        mismatchAttempts += 1
      }
    }
    priorTotal += 1
    if (attempt.completed) priorCompleted += 1
  }
  const evaluation = evaluatePersonalPreferenceReplayWithMoonBit({
    policyKind: 'goal_advance',
    policyScores,
    baselineScores,
    matchedDays: matchedAttempts,
    mismatchDays: mismatchAttempts,
  })
  const totalAttempts = ordered.length
  const completedAttempts = ordered.filter((attempt) => attempt.completed).length
  const failedAttempts = totalAttempts - completedAttempts
  const successRate = totalAttempts === 0
    ? 0
    : Math.round((completedAttempts / totalAttempts) * 100)
  let recentFailureStreak = 0
  for (let index = ordered.length - 1; index >= 0; index -= 1) {
    if (ordered[index].completed) break
    recentFailureStreak += 1
  }
  const gate = selectPersonalGoalAdvanceGateWithMoonBit({
    goalId,
    replayVerdict: evaluation.verdict,
    replayConfidence: evaluation.confidence,
    recentFailureStreak,
    judgedAttempts: evaluation.judgedDays,
    failedAttempts,
    successRate,
  })
  const coverage = totalAttempts === 0
    ? 0
    : Math.round((evaluation.judgedDays / totalAttempts) * 100)
  const interval = `95% 区间 ${signed(evaluation.lowerBound)}..${signed(evaluation.upperBound)}`
  const streakNote = recentFailureStreak > 0
    ? `；最近连续 ${recentFailureStreak} 次执行失败`
    : ''
  let statement = ''
  if (evaluation.verdict === 'insufficient' && evaluation.reasonCode === 'insufficient_contrast') {
    statement = `目标执行回放一致 ${evaluation.matchedDays} 次、不一致 ${evaluation.mismatchDays} 次，缺少门控对比样本，暂保持自动推进「${goalTitle}」${streakNote}`
  } else if (evaluation.verdict === 'insufficient') {
    statement = `目标执行回放可用判定 ${evaluation.judgedDays} 次（覆盖 ${coverage}%），样本不足，暂保持自动推进「${goalTitle}」${streakNote}`
  } else if (evaluation.verdict === 'promising') {
    statement = `目标执行回放 ${evaluation.judgedDays} 次（覆盖 ${coverage}%）：判定样本实际成功率 ${evaluation.policyEstimatedRate}%，按证据门控估计 ${evaluation.baselineActualRate}%，提升 ${signed(evaluation.uplift)} 个百分点（${interval}），建议继续自动推进`
  } else if (evaluation.verdict === 'not_beneficial') {
    statement = `目标执行回放 ${evaluation.judgedDays} 次（覆盖 ${coverage}%）：判定样本实际成功率 ${evaluation.policyEstimatedRate}%，按证据门控估计 ${evaluation.baselineActualRate}%，下降 ${Math.abs(evaluation.uplift)} 个百分点（${interval}），已暂缓自动推进，建议先重试失败步骤或调整计划${streakNote}`
  } else {
    statement = `目标执行回放 ${evaluation.judgedDays} 次（覆盖 ${coverage}%）：自动推进与证据门控相差 ${signed(evaluation.uplift)} 个百分点（${interval}），证据尚不确定，推进前建议先确认${streakNote}`
  }
  return {
    goalId,
    goalTitle,
    totalAttempts,
    judgedAttempts: evaluation.judgedDays,
    coverage,
    completedAttempts,
    failedAttempts,
    successRate,
    matchedAttempts: evaluation.matchedDays,
    mismatchAttempts: evaluation.mismatchDays,
    policyEstimatedRate: evaluation.policyEstimatedRate,
    gatedEstimatedRate: evaluation.baselineActualRate,
    uplift: evaluation.uplift,
    lowerBound: evaluation.lowerBound,
    upperBound: evaluation.upperBound,
    verdict: evaluation.verdict,
    reasonCode: evaluation.reasonCode,
    recommendation: evaluation.recommendation,
    confidence: evaluation.confidence,
    gate: gate.gate,
    gateReasonCode: gate.reasonCode,
    gateConfidence: gate.confidence,
    suppressed: gate.suppressed,
    recentFailureStreak,
    statement,
  }
}

/**
 * 对目标推进做无前视泄漏的走步式离线回放：
 * 每个历史步骤只看更早的执行结果，先用证据门控决定“自动推进还是先按住”，
 * 一致样本直接使用实际结果，不一致样本用更早的目标成功率做直接法插补，
 * 再由 MoonBit 计算配对差分的 95% 区间与推进门控（allow/confirm/block）。
 */
export async function buildPersonalGoalReplay(
  agentId: string,
  options: GoalReplayOptions = {}
): Promise<GoalReplayReport> {
  const now = options.now ?? new Date()
  const windowDays = clampWindowDays(options.windowDays)
  const windowStart = now.getTime() - windowDays * 86_400_000
  let rows: GoalReplayRow[]
  if (options.rows) {
    rows = options.rows
  } else {
    rows = await db.personalGoalStep.findMany({
      where: {
        goal: { agentId, status: { in: ['active', 'waiting_user'] } },
        status: { in: ['completed', 'failed'] },
        startedAt: { gte: new Date(windowStart) },
      },
      orderBy: { startedAt: 'asc' },
      take: 400,
      select: {
        goalId: true,
        title: true,
        status: true,
        startedAt: true,
        goal: { select: { title: true } },
      },
    }).then((entries) => entries.map((entry) => ({
      goalId: entry.goalId,
      goalTitle: entry.goal?.title ?? '',
      stepTitle: entry.title,
      status: entry.status,
      startedAt: entry.startedAt,
    }))).catch(() => [] as GoalReplayRow[])
  }
  const byGoal = buildAttemptsByGoal(rows, windowStart)
  const replays: GoalReplayEntry[] = Array.from(byGoal.entries())
    .map(([goalId, bucket]) => buildGoalReplayEntry(
      goalId,
      bucket.goalTitle,
      bucket.attempts
    ))
    .filter((entry) => entry.totalAttempts > 0)
    .sort((left, right) => (
      right.judgedAttempts - left.judgedAttempts
      || right.totalAttempts - left.totalAttempts
      || left.goalTitle.localeCompare(right.goalTitle)
    ))
  const held = replays.filter((entry) => entry.gate === 'block').length
  const sampled = replays.filter((entry) => entry.judgedAttempts > 0).length
  const summary = replays.length === 0
    ? '暂无目标步骤执行记录，目标离线回放仍在等待样本'
    : `目标离线回放覆盖 ${replays.length} 个目标：${sampled} 个已积累判定样本，${held} 个已暂缓自动推进`
  return {
    generatedAt: now.toISOString(),
    windowDays,
    totalGoals: replays.length,
    replays,
    summary,
  }
}
