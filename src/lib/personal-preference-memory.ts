import { db } from '@/lib/db'
import {
  scorePersonalPreferenceEvidenceWithMoonBit,
  type MoonBitPreferenceEvidenceItem,
  type MoonBitPreferenceEvidenceScore,
  type MoonBitPreferenceEvidenceStatus,
} from '@/lib/constraint/moonbit-runtime'
import {
  getInboxPatrolOverview,
  type InboxPatrolDigest,
} from '@/lib/personal-inbox-patrol'
import { resolveActiveScheduleMutes } from '@/lib/personal-schedule-mutes'
import type { DailyPlanDensity } from '@/lib/personal-daily-plan-prefs'

export type PreferenceEvidenceStatus = MoonBitPreferenceEvidenceStatus

export type PreferenceSignalKind =
  | 'plan_density'
  | 'plan_focus'
  | 'schedule_acceptance'
  | 'review_cadence'
  | 'patrol_autonomy'
  | 'correction_theme'

export interface PreferenceEvidence {
  source: 'daily_plan' | 'review_feedback' | 'schedule' | 'patrol' | 'correction' | 'memory'
  summary: string
  count?: number
  at?: string
}

export interface PreferenceSignal {
  id: string
  kind: PreferenceSignalKind
  label: string
  statement: string
  status: PreferenceEvidenceStatus
  confidence: number
  sampleSize: number
  supportRate: number
  evidence: PreferenceEvidence[]
  needsClarification: boolean
  clarificationQuestion?: string
  suggestion?: {
    density?: DailyPlanDensity
    focusMinutes?: number
  }
}

export interface PreferenceClarification {
  id: string
  signalId: string
  question: string
  reason: string
  confidence: number
}

export interface PersonalPreferenceMemory {
  generatedAt: string
  windowDays: number
  signals: PreferenceSignal[]
  clarifications: PreferenceClarification[]
  summary: string
}

interface PlanSample {
  dateKey: string
  density: DailyPlanDensity
  focusMinutes: number | null
  action: 'done' | 'skip'
  at: string
  note: string
}

interface OutcomeBucket {
  done: number
  skip: number
  latestAt: string
  notes: string[]
}

interface MemoryBlockLite {
  label: string
  content: string
  version: number
  updatedAt?: Date | string
}

interface ReviewRow {
  helpfull: boolean
  note: string
  reviewDateKey: string
  createdAt: Date
}

interface CorrectionRow {
  correctionText: string | null
  createdAt: Date
}

export interface PreferenceMemoryOptions {
  now?: Date
  windowDays?: number
  patrolHistory?: InboxPatrolDigest[]
}

const DENSITY_LABELS: Record<DailyPlanDensity, string> = {
  concise: '精简',
  standard: '标准',
  detailed: '详细',
}

const CORRECTION_THEMES = [
  {
    id: 'concise',
    label: '偏好简洁',
    pattern: /简洁|简短|精简|太长|啰嗦|别写太多|少说/,
  },
  {
    id: 'detailed',
    label: '希望更详细',
    pattern: /详细|展开|具体一点|更完整|解释清楚/,
  },
  {
    id: 'confirm_first',
    label: '先确认再行动',
    pattern: /先问|确认一下|别自动|不要自动|别猜|先征求/,
  },
  {
    id: 'proactive',
    label: '更主动提醒',
    pattern: /主动|提醒我|别等|提前告诉/,
  },
] as const

function isDensity(value: unknown): value is DailyPlanDensity {
  return value === 'concise' || value === 'standard' || value === 'detailed'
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

function parsePlanSample(
  metadata: string,
  updatedAt: Date,
  windowStart: Date
): PlanSample | null {
  const meta = readRecord(metadata)
  const feedback = meta.dailyPlanFeedback && typeof meta.dailyPlanFeedback === 'object'
    ? meta.dailyPlanFeedback as Record<string, unknown>
    : null
  const action = feedback?.action === 'done' || feedback?.action === 'skip'
    ? feedback.action
    : null
  if (!action) return null
  const dateKey = typeof meta.dateKey === 'string' ? meta.dateKey : ''
  if (!dateKey) return null
  const at = typeof feedback?.at === 'string' && Number.isFinite(new Date(feedback.at).getTime())
    ? feedback.at
    : updatedAt instanceof Date && Number.isFinite(updatedAt.getTime())
      ? updatedAt.toISOString()
      : ''
  const atMs = at ? new Date(at).getTime() : updatedAt instanceof Date ? updatedAt.getTime() : NaN
  if (!Number.isFinite(atMs) || atMs < windowStart.getTime()) return null
  return {
    dateKey,
    density: isDensity(meta.density) ? meta.density : 'standard',
    focusMinutes: typeof meta.focusMinutes === 'number' && Number.isFinite(meta.focusMinutes)
      ? Math.round(meta.focusMinutes)
      : null,
    action,
    at,
    note: typeof feedback?.note === 'string' ? feedback.note.slice(0, 300) : '',
  }
}

function emptyBucket(): OutcomeBucket {
  return { done: 0, skip: 0, latestAt: '', notes: [] }
}

function addToBucket(bucket: OutcomeBucket, sample: PlanSample): void {
  if (sample.action === 'done') bucket.done += 1
  else bucket.skip += 1
  if (!bucket.latestAt || new Date(sample.at).getTime() > new Date(bucket.latestAt).getTime()) {
    bucket.latestAt = sample.at
  }
  if (sample.note && bucket.notes.length < 3) bucket.notes.push(sample.note)
}

function totalOf(bucket: OutcomeBucket): number {
  return bucket.done + bucket.skip
}

function rateOf(bucket: OutcomeBucket): number {
  const total = totalOf(bucket)
  return total === 0 ? 0 : Math.round((bucket.done / total) * 100)
}

function pickBestBucket<T extends string | number>(
  buckets: Array<{ key: T; bucket: OutcomeBucket }>
): { key: T; bucket: OutcomeBucket } | null {
  const eligible = buckets.filter((entry) => totalOf(entry.bucket) >= 2)
  if (eligible.length === 0) return null
  return eligible.slice().sort((left, right) => (
    rateOf(right.bucket) - rateOf(left.bucket)
    || totalOf(right.bucket) - totalOf(left.bucket)
  ))[0]
}

function explicitDensity(blocks: MemoryBlockLite[], density: DailyPlanDensity): MemoryBlockLite | null {
  for (const block of blocks) {
    const content = block.content || ''
    if (!/计划|简报|日程|回复|表达/.test(content)) continue
    if (density === 'concise' && /精简|简洁|简短/.test(content)) return block
    if (density === 'detailed' && /详细|完整|展开/.test(content)) return block
    if (density === 'standard' && /标准/.test(content)) return block
  }
  return null
}

function explicitFocus(blocks: MemoryBlockLite[], focusMinutes: number): MemoryBlockLite | null {
  for (const block of blocks) {
    const content = block.content || ''
    if (!/专注|工作|学习|时间块/.test(content)) continue
    const matches = content.matchAll(/(\d{2,3})\s*分钟/g)
    for (const match of matches) {
      if (Number(match[1]) === focusMinutes) return block
    }
  }
  return null
}

function memoryEvidence(block: MemoryBlockLite): PreferenceEvidence {
  const updatedAt = block.updatedAt instanceof Date
    ? block.updatedAt.toISOString()
    : typeof block.updatedAt === 'string'
      ? block.updatedAt
      : undefined
  return {
    source: 'memory',
    summary: `${block.label} v${block.version}：${block.content.slice(0, 140)}`,
    ...(updatedAt ? { at: updatedAt } : {}),
  }
}

function clarificationFor(
  signal: PreferenceSignal,
  question: string
): PreferenceClarification | null {
  if (!signal.needsClarification || !question) return null
  return {
    id: signal.id,
    signalId: signal.id,
    question,
    reason: `${signal.statement}（置信度 ${signal.confidence}%）`,
    confidence: signal.confidence,
  }
}

function buildSignal(
  score: MoonBitPreferenceEvidenceScore,
  metadata: Omit<
    PreferenceSignal,
    'id' | 'status' | 'confidence' | 'sampleSize' | 'supportRate' | 'needsClarification'
  > & { id?: string }
): PreferenceSignal {
  return {
    id: metadata.id || score.id,
    kind: metadata.kind,
    label: metadata.label,
    statement: metadata.statement,
    status: score.status,
    confidence: score.confidence,
    sampleSize: score.total,
    supportRate: score.supportRate,
    evidence: metadata.evidence,
    needsClarification: score.needsClarification,
    ...(metadata.clarificationQuestion
      ? { clarificationQuestion: metadata.clarificationQuestion }
      : {}),
    ...(metadata.suggestion ? { suggestion: metadata.suggestion } : {}),
  }
}

/**
 * 从每日计划反馈、周复盘、巡检自动应用、时间块与明确纠正中推导带来源置信度的偏好记忆。
 * 结果完全由本地记录确定性生成，不改写用户记忆；混合或冲突证据会生成主动澄清问题。
 */
export async function buildPersonalPreferenceMemory(
  agentId: string,
  options: PreferenceMemoryOptions = {}
): Promise<PersonalPreferenceMemory> {
  const now = options.now ?? new Date()
  const windowDays = Math.min(90, Math.max(1, Math.floor(options.windowDays ?? 30)))
  const windowStart = new Date(now.getTime() - windowDays * 86_400_000)

  const [
    planRows,
    reviewRows,
    correctionRows,
    memoryBlocks,
    patrolHistory,
    acceptedBlocks,
    activeMutes,
  ] = await Promise.all([
    db.personalInboxItem.findMany({
      where: {
        agentId,
        source: 'manual',
        externalId: { startsWith: 'daily-plan:' },
        status: { in: ['done', 'archived'] },
      },
      orderBy: { updatedAt: 'desc' },
      take: 30,
      select: { metadata: true, updatedAt: true },
    }).catch(() => [] as Array<{ metadata: string; updatedAt: Date }>),
    db.personalReviewFeedback.findMany({
      where: { agentId, createdAt: { gte: windowStart } },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: { helpfull: true, note: true, reviewDateKey: true, createdAt: true },
    }).catch(() => [] as ReviewRow[]),
    db.executionTrace.findMany({
      where: {
        agentId,
        feedback: 'corrected',
        correctionText: { not: null },
        createdAt: { gte: windowStart },
      },
      orderBy: { createdAt: 'desc' },
      take: 30,
      select: { correctionText: true, createdAt: true },
    }).catch(() => [] as CorrectionRow[]),
    db.memoryBlock.findMany({
      where: { agentId, pinned: true },
      orderBy: { updatedAt: 'desc' },
      take: 10,
      select: { label: true, content: true, version: true, updatedAt: true },
    }).catch(() => [] as MemoryBlockLite[]),
    options.patrolHistory
      ? Promise.resolve(options.patrolHistory)
      : getInboxPatrolOverview(agentId, 10)
        .then((overview) => overview.history)
        .catch(() => [] as InboxPatrolDigest[]),
    db.task.count({
      where: {
        agentId,
        description: { contains: '[schedule-block:' },
        createdAt: { gte: windowStart },
      },
    }).catch(() => 0),
    resolveActiveScheduleMutes(agentId, now).catch(() => []),
  ])

  const planSamplesByDate = new Map<string, PlanSample>()
  for (const row of planRows) {
    const sample = parsePlanSample(row.metadata, row.updatedAt, windowStart)
    if (sample && !planSamplesByDate.has(sample.dateKey)) {
      planSamplesByDate.set(sample.dateKey, sample)
    }
  }
  const planSamples = planSamplesByDate.values().toArray()

  const densityBuckets = new Map<DailyPlanDensity, OutcomeBucket>()
  const focusBuckets = new Map<number, OutcomeBucket>()
  for (const sample of planSamples) {
    const densityBucket = densityBuckets.get(sample.density) ?? emptyBucket()
    addToBucket(densityBucket, sample)
    densityBuckets.set(sample.density, densityBucket)
    if (sample.focusMinutes !== null) {
      const focusBucket = focusBuckets.get(sample.focusMinutes) ?? emptyBucket()
      addToBucket(focusBucket, sample)
      focusBuckets.set(sample.focusMinutes, focusBucket)
    }
  }

  const bestDensity = pickBestBucket(
    Array.from(densityBuckets.entries()).map(([key, bucket]) => ({ key, bucket }))
  )
  const bestFocus = pickBestBucket(
    Array.from(focusBuckets.entries()).map(([key, bucket]) => ({ key, bucket }))
  )

  const items: MoonBitPreferenceEvidenceItem[] = []
  const addItem = (item: MoonBitPreferenceEvidenceItem) => items.push(item)

  let densityComparisonId = ''
  if (bestDensity) {
    const others = Array.from(densityBuckets.entries())
      .filter(([density]) => density !== bestDensity.key)
      .map(([density, bucket]) => ({ density, bucket }))
    if (others.length > 0) {
      densityComparisonId = `density:compare:${bestDensity.key}`
      const altDone = others.reduce((total, entry) => total + entry.bucket.done, 0)
      const altSkip = others.reduce((total, entry) => total + entry.bucket.skip, 0)
      addItem({
        id: densityComparisonId,
        supports: bestDensity.bucket.done + altSkip,
        contradicts: bestDensity.bucket.skip + altDone,
        explicit: Boolean(explicitDensity(memoryBlocks, bestDensity.key)),
      })
    } else {
      addItem({
        id: `density:${bestDensity.key}`,
        supports: bestDensity.bucket.done,
        contradicts: bestDensity.bucket.skip,
        explicit: Boolean(explicitDensity(memoryBlocks, bestDensity.key)),
      })
    }
  }

  let focusComparisonId = ''
  if (bestFocus) {
    const others = Array.from(focusBuckets.entries())
      .filter(([minutes]) => minutes !== bestFocus.key)
      .map(([minutes, bucket]) => ({ minutes, bucket }))
    if (others.length > 0) {
      focusComparisonId = `focus:compare:${bestFocus.key}`
      const altDone = others.reduce((total, entry) => total + entry.bucket.done, 0)
      const altSkip = others.reduce((total, entry) => total + entry.bucket.skip, 0)
      addItem({
        id: focusComparisonId,
        supports: bestFocus.bucket.done + altSkip,
        contradicts: bestFocus.bucket.skip + altDone,
        explicit: Boolean(explicitFocus(memoryBlocks, bestFocus.key)),
      })
    } else {
      addItem({
        id: `focus:${bestFocus.key}`,
        supports: bestFocus.bucket.done,
        contradicts: bestFocus.bucket.skip,
        explicit: Boolean(explicitFocus(memoryBlocks, bestFocus.key)),
      })
    }
  }

  const helpfulReviews = reviewRows.filter((row) => row.helpfull).length
  const unhelpfulReviews = reviewRows.length - helpfulReviews
  if (reviewRows.length >= 2) {
    addItem({
      id: 'review:cadence',
      supports: helpfulReviews,
      contradicts: unhelpfulReviews,
      explicit: false,
    })
  }

  const patrolAutoApplied = patrolHistory.reduce(
    (total, entry) => total + Math.max(0, Math.round(Number(entry.autoApplied?.processed) || 0)),
    0
  )
  const patrolWaiting = patrolHistory.reduce((total, entry) => {
    const ids = new Set<string>()
    let anonymous = 0
    for (const item of [...(entry.pendingConfirm ?? []), ...(entry.applyCandidates ?? [])]) {
      const itemId = item && typeof item === 'object' && 'itemId' in item
        ? (item as { itemId?: unknown }).itemId
        : null
      if (typeof itemId === 'string' && itemId) ids.add(itemId)
      else anonymous += 1
    }
    return total + ids.size + anonymous
  }, 0)
  if (patrolAutoApplied + patrolWaiting >= 2) {
    addItem({
      id: 'patrol:autonomy',
      supports: patrolAutoApplied,
      contradicts: patrolWaiting,
      explicit: false,
    })
  }

  const muteCount = activeMutes.length
  if (acceptedBlocks + muteCount >= 2) {
    addItem({
      id: 'schedule:acceptance',
      supports: acceptedBlocks,
      contradicts: muteCount,
      explicit: false,
    })
  }

  const scores = scorePersonalPreferenceEvidenceWithMoonBit(items)
  const scoreById = new Map(scores.map((score) => [score.id, score]))
  const signals: PreferenceSignal[] = []

  if (bestDensity) {
    const score = scoreById.get(densityComparisonId || `density:${bestDensity.key}`)
    if (score && score.total >= 2) {
      const alternatives = Array.from(densityBuckets.entries())
        .filter(([density]) => density !== bestDensity.key)
        .map(([density, bucket]) => ({ density, bucket }))
        .filter((entry) => totalOf(entry.bucket) > 0)
      const evidence: PreferenceEvidence[] = [{
        source: 'daily_plan',
        summary: `${DENSITY_LABELS[bestDensity.key]}计划完成 ${bestDensity.bucket.done} / 跳过 ${bestDensity.bucket.skip}`,
        count: totalOf(bestDensity.bucket),
        at: bestDensity.bucket.latestAt || undefined,
      }]
      for (const alternative of alternatives) {
        evidence.push({
          source: 'daily_plan',
          summary: `${DENSITY_LABELS[alternative.density]}计划完成 ${alternative.bucket.done} / 跳过 ${alternative.bucket.skip}`,
          count: totalOf(alternative.bucket),
          at: alternative.bucket.latestAt || undefined,
        })
      }
      const explicitBlock = explicitDensity(memoryBlocks, bestDensity.key)
      if (explicitBlock) evidence.push(memoryEvidence(explicitBlock))
      const comparison = alternatives
        .filter((entry) => totalOf(entry.bucket) >= 2)
        .sort((left, right) => rateOf(right.bucket) - rateOf(left.bucket))[0]
      const comparisonText = comparison
        ? `，高于「${DENSITY_LABELS[comparison.density]}」的 ${rateOf(comparison.bucket)}%`
        : ''
      const statement = `最近「${DENSITY_LABELS[bestDensity.key]}」计划完成率 ${rateOf(bestDensity.bucket)}%（${bestDensity.bucket.done}/${totalOf(bestDensity.bucket)}）${comparisonText}`
      const question = comparison
        ? `你最近在「${DENSITY_LABELS[bestDensity.key]}」与「${DENSITY_LABELS[comparison.density]}」计划上的完成率接近，是否希望默认采用「${DENSITY_LABELS[bestDensity.key]}」？`
        : `你最近「${DENSITY_LABELS[bestDensity.key]}」计划的完成率是 ${rateOf(bestDensity.bucket)}%，是否希望把它设为默认密度？`
      signals.push(buildSignal(score, {
        kind: 'plan_density',
        label: '计划密度',
        statement,
        evidence,
        clarificationQuestion: question,
        suggestion: { density: bestDensity.key },
      }))
    }
  }

  if (bestFocus) {
    const score = scoreById.get(focusComparisonId || `focus:${bestFocus.key}`)
    if (score && score.total >= 2) {
      const alternatives = Array.from(focusBuckets.entries())
        .filter(([minutes]) => minutes !== bestFocus.key)
        .map(([minutes, bucket]) => ({ minutes, bucket }))
        .filter((entry) => totalOf(entry.bucket) > 0)
      const evidence: PreferenceEvidence[] = [{
        source: 'daily_plan',
        summary: `${bestFocus.key} 分钟专注完成 ${bestFocus.bucket.done} / 跳过 ${bestFocus.bucket.skip}`,
        count: totalOf(bestFocus.bucket),
        at: bestFocus.bucket.latestAt || undefined,
      }]
      for (const alternative of alternatives) {
        evidence.push({
          source: 'daily_plan',
          summary: `${alternative.minutes} 分钟专注完成 ${alternative.bucket.done} / 跳过 ${alternative.bucket.skip}`,
          count: totalOf(alternative.bucket),
          at: alternative.bucket.latestAt || undefined,
        })
      }
      const explicitBlock = explicitFocus(memoryBlocks, bestFocus.key)
      if (explicitBlock) evidence.push(memoryEvidence(explicitBlock))
      const comparison = alternatives
        .filter((entry) => totalOf(entry.bucket) >= 2)
        .sort((left, right) => rateOf(right.bucket) - rateOf(left.bucket))[0]
      const comparisonText = comparison
        ? `，高于 ${comparison.minutes} 分钟的 ${rateOf(comparison.bucket)}%`
        : ''
      const statement = `最近 ${bestFocus.key} 分钟专注完成率 ${rateOf(bestFocus.bucket)}%（${bestFocus.bucket.done}/${totalOf(bestFocus.bucket)}）${comparisonText}`
      const question = comparison
        ? `你最近在 ${bestFocus.key} 分钟与 ${comparison.minutes} 分钟专注上的完成率不同，是否希望把 ${bestFocus.key} 分钟设为默认时长？`
        : `你最近 ${bestFocus.key} 分钟专注的完成率是 ${rateOf(bestFocus.bucket)}%，是否希望把它设为默认专注时长？`
      signals.push(buildSignal(score, {
        kind: 'plan_focus',
        label: '专注时长',
        statement,
        evidence,
        clarificationQuestion: question,
        suggestion: { focusMinutes: bestFocus.key },
      }))
    }
  }

  const reviewScore = scoreById.get('review:cadence')
  if (reviewScore && reviewScore.total >= 2) {
    const statement = reviewScore.status === 'positive'
      ? `周复盘反馈「有用」${helpfulReviews}/${reviewRows.length}（${reviewScore.supportRate}%），当前复盘节奏合适`
      : reviewScore.status === 'negative'
        ? `周复盘反馈「不太有用」${unhelpfulReviews}/${reviewRows.length}，建议降低频率或精简重点`
        : `周复盘有用与不太有用 ${helpfulReviews}/${reviewRows.length}，节奏可能需要调整`
    const evidence: PreferenceEvidence[] = reviewRows.slice(0, 3).map((row) => ({
      source: 'review_feedback',
      summary: `${row.reviewDateKey}：${row.helpfull ? '有用' : '不太有用'}${row.note ? ` · ${row.note.slice(0, 80)}` : ''}`,
      at: row.createdAt instanceof Date ? row.createdAt.toISOString() : undefined,
    }))
    signals.push(buildSignal(reviewScore, {
      kind: 'review_cadence',
      label: '复盘节奏',
      statement,
      evidence,
      clarificationQuestion: '周复盘的有用反馈各占一部分，你希望改为隔周投递，还是保持每周但只保留 2 条重点？',
    }))
  }

  const patrolScore = scoreById.get('patrol:autonomy')
  if (patrolScore && patrolScore.total >= 2) {
    const statement = patrolScore.status === 'positive'
      ? `巡检自动应用 ${patrolAutoApplied} 条，待确认 ${patrolWaiting} 条（自动采用率 ${patrolScore.supportRate}%）`
      : patrolScore.status === 'negative'
        ? `巡检待确认 ${patrolWaiting} 条、自动应用 ${patrolAutoApplied} 条，建议提高自动应用门槛或先暂停`
        : `巡检自动应用 ${patrolAutoApplied} 条与待确认 ${patrolWaiting} 条接近（采用率 ${patrolScore.supportRate}%）`
    signals.push(buildSignal(patrolScore, {
      kind: 'patrol_autonomy',
      label: '巡检自主度',
      statement,
      evidence: [{
        source: 'patrol',
        summary: `最近 ${patrolHistory.length} 次巡检摘要`,
        count: patrolHistory.length,
      }],
      clarificationQuestion: '巡检建议的自动应用与待确认比例接近，你希望继续自动处理低风险项，还是全部先确认？',
    }))
  }

  const scheduleScore = scoreById.get('schedule:acceptance')
  if (scheduleScore && scheduleScore.total >= 2) {
    const statement = scheduleScore.status === 'positive'
      ? `最近 ${windowDays} 天接受 ${acceptedBlocks} 个专注时间块，当前 ${muteCount} 个步骤被静音（接受率 ${scheduleScore.supportRate}%）`
      : scheduleScore.status === 'negative'
        ? `当前 ${muteCount} 个步骤被静音，仅接受 ${acceptedBlocks} 个专注时间块，建议减少自动排期`
        : `接受 ${acceptedBlocks} 个时间块、静音 ${muteCount} 个步骤，排期偏好接近对半`
    signals.push(buildSignal(scheduleScore, {
      kind: 'schedule_acceptance',
      label: '时间块接受度',
      statement,
      evidence: [{
        source: 'schedule',
        summary: `接受 ${acceptedBlocks} 个时间块 / 当前静音 ${muteCount} 个步骤`,
        count: scheduleScore.total,
      }],
      clarificationQuestion: '近期既有接受也有静音的时间块，你希望减少自动排期，还是只在优先级更高时排期？',
    }))
  }

  for (const theme of CORRECTION_THEMES) {
    const matches = correctionRows.filter((row) => theme.pattern.test(row.correctionText || ''))
    if (matches.length < 2) continue
    const confidence = Math.min(90, 40 + matches.length * 12)
    const evidence: PreferenceEvidence[] = matches.slice(0, 3).map((row) => ({
      source: 'correction',
      summary: (row.correctionText || '').slice(0, 120),
      at: row.createdAt instanceof Date ? row.createdAt.toISOString() : undefined,
    }))
    signals.push({
      id: `correction:${theme.id}`,
      kind: 'correction_theme',
      label: '明确纠正',
      statement: `最近 ${correctionRows.length} 条明确纠正中，${matches.length} 条提到「${theme.label}」`,
      status: 'positive',
      confidence,
      sampleSize: matches.length,
      supportRate: 100,
      evidence,
      needsClarification: false,
    })
  }

  signals.sort((left, right) => (
    right.confidence - left.confidence
    || right.sampleSize - left.sampleSize
    || left.id.localeCompare(right.id)
  ))
  const limitedSignals = signals.slice(0, 8)
  const clarifications = limitedSignals
    .map((signal) => clarificationFor(signal, signal.clarificationQuestion || ''))
    .filter((entry): entry is PreferenceClarification => Boolean(entry))
    .slice(0, 3)
  const summary = limitedSignals.length > 0
    ? `已从行为与反馈形成 ${limitedSignals.length} 条带置信度的偏好信号，最可信：${limitedSignals[0].statement}`
      + (clarifications.length > 0 ? `；其中 ${clarifications.length} 条建议先向用户澄清` : '')
    : '偏好证据仍在积累：完成每日计划、周复盘或巡检反馈后会形成可解释的偏好记忆'

  return {
    generatedAt: now.toISOString(),
    windowDays,
    signals: limitedSignals,
    clarifications,
    summary,
  }
}
