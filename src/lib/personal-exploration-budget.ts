import {
  derivePersonalExplorationBudgetWithMoonBit,
  type MoonBitExplorationBudgetStatus,
} from '@/lib/constraint/moonbit-runtime'
import type { PreferenceReplayReport } from '@/lib/personal-preference-replay'
import type { GoalReplayReport } from '@/lib/personal-goal-replay'

export type PersonalExplorationBudgetStatus = MoonBitExplorationBudgetStatus

export interface PersonalExplorationBudgetSignals {
  preferenceHold: number
  preferencePromising: number
  preferenceClarify: number
  goalSuppressed: number
  goalPromising: number
  goalConfirm: number
}

export interface PersonalExplorationBudget {
  percent: number
  status: PersonalExplorationBudgetStatus
  reasonCode: string
  statement: string
  signals: PersonalExplorationBudgetSignals
}

export interface PersonalExplorationBudgetInput {
  preferenceReplay?: PreferenceReplayReport | null
  goalReplay?: GoalReplayReport | null
}

const STATUS_LABELS: Record<PersonalExplorationBudgetStatus, string> = {
  cautious: '收紧探索',
  neutral: '常规探索',
  exploratory: '扩大探索',
}

const REASON_LABELS: Record<string, string> = {
  replay_negative_strong: '离线回放连续出现负向门控，探索预算大幅收紧',
  replay_negative: '离线回放出现负向门控，探索预算收紧',
  replay_mixed: '离线回放正负信号并存，探索预算保持中性',
  replay_positive_strong: '多项离线回放显示正向收益，探索预算上调',
  replay_positive: '离线回放显示正向收益，探索预算上调',
  replay_uncertain: '离线回放证据尚不确定，维持常规探索预算',
  replay_insufficient: '暂无足够离线回放证据，维持常规探索预算',
}

function countPreferenceSignals(
  report: PreferenceReplayReport | null | undefined
): { hold: number; promising: number; clarify: number } {
  let hold = 0
  let promising = 0
  let clarify = 0
  for (const entry of report?.replays ?? []) {
    if (entry.recommendation === 'hold') hold += 1
    if (entry.verdict === 'promising') promising += 1
    if (entry.recommendation === 'clarify') clarify += 1
  }
  return { hold, promising, clarify }
}

function countGoalSignals(
  report: GoalReplayReport | null | undefined
): { suppressed: number; promising: number; confirm: number } {
  let suppressed = 0
  let promising = 0
  let confirm = 0
  for (const entry of report?.replays ?? []) {
    if (entry.suppressed) suppressed += 1
    if (entry.gate === 'confirm') confirm += 1
    if (entry.verdict === 'promising' && !entry.suppressed) promising += 1
  }
  return { suppressed, promising, confirm }
}

function fallbackBudget(signals: PersonalExplorationBudgetSignals): PersonalExplorationBudget {
  return {
    percent: 100,
    status: 'neutral',
    reasonCode: 'budget_unavailable',
    statement: '探索预算组件暂不可用，维持常规探索预算（100%）',
    signals,
  }
}

/**
 * 把偏好回放与目标回放的结论汇总成巡检策略实验的探索预算：
 * 负向门控收紧探索 bonus，正向收益扩大探索，默认 100% 保持既有行为不变。
 */
export function derivePersonalExplorationBudget(
  input: PersonalExplorationBudgetInput
): PersonalExplorationBudget {
  const preference = countPreferenceSignals(input.preferenceReplay)
  const goal = countGoalSignals(input.goalReplay)
  const signals: PersonalExplorationBudgetSignals = {
    preferenceHold: preference.hold,
    preferencePromising: preference.promising,
    preferenceClarify: preference.clarify,
    goalSuppressed: goal.suppressed,
    goalPromising: goal.promising,
    goalConfirm: goal.confirm,
  }
  let decision
  try {
    decision = derivePersonalExplorationBudgetWithMoonBit(signals)
  } catch {
    return fallbackBudget(signals)
  }
  const statement = `${STATUS_LABELS[decision.status]}（预算 ${decision.percent}%）：${
    REASON_LABELS[decision.reasonCode] ?? decision.reasonCode
  }`
  return {
    percent: decision.percent,
    status: decision.status,
    reasonCode: decision.reasonCode,
    statement,
    signals,
  }
}

/**
 * 为巡检运行时按智能体解析探索预算：回放构建失败或缺少样本时降级为 100%。
 * 这里用动态 import 避免 personal-inbox-patrol ↔ preference-memory 的静态循环依赖。
 */
export async function resolvePersonalExplorationBudget(
  agentId: string,
  options: { now?: Date } = {}
): Promise<PersonalExplorationBudget> {
  const now = options.now ?? new Date()
  try {
    const [{ buildPersonalPreferenceReplay }, { buildPersonalGoalReplay }] = await Promise.all([
      import('@/lib/personal-preference-replay'),
      import('@/lib/personal-goal-replay'),
    ])
    const [preferenceReplay, goalReplay] = await Promise.all([
      buildPersonalPreferenceReplay(agentId, { now }).catch(() => null),
      buildPersonalGoalReplay(agentId, { now }).catch(() => null),
    ])
    return derivePersonalExplorationBudget({ preferenceReplay, goalReplay })
  } catch {
    return fallbackBudget({
      preferenceHold: 0,
      preferencePromising: 0,
      preferenceClarify: 0,
      goalSuppressed: 0,
      goalPromising: 0,
      goalConfirm: 0,
    })
  }
}

export function summarizeExplorationBudget(
  budget: PersonalExplorationBudget | null | undefined
): { percent: number; status: string; reasonCode: string } | undefined {
  if (!budget) return undefined
  return {
    percent: budget.percent,
    status: budget.status,
    reasonCode: budget.reasonCode,
  }
}
