import { db } from '@/lib/db'
import { evaluateEvolutionFlywheelWithMoonBit } from '@/lib/constraint/moonbit-runtime'
import { createNamedLogger } from '@/lib/logger'
import { createEvolutionRun } from '@/lib/evolution/orchestrator'
import { executeEvolutionRun } from '@/lib/evolution/run-executor'
import { DEFAULT_EVOLUTION_BUDGET, type EvolutionBudget } from '@/lib/evolution/types'

const logger = createNamedLogger('evolution-flywheel')
const ACTIVE_RUN_STATUSES = new Set(['pending', 'running'])
const FAILURE_RETRY_INTERVAL_MS = 15 * 60_000

export interface FlywheelSnapshot {
  activeCases: number
  pendingCandidates: number
  pendingReleases: number
  activeRuns: number
  datasetVersion: number
  baselineVersion: number
  latestRun: {
    id: string
    status: string
    datasetVersion: number | null
    baselineVersion: number
    updatedAt: Date
  } | null
}

export interface FlywheelAdvanceResult {
  snapshot: FlywheelSnapshot
  decision: ReturnType<typeof evaluateEvolutionFlywheelWithMoonBit>
  run: null | { id: string; status: string; executed: boolean }
}

export interface FlywheelAgentSweepResult {
  evaluated: number
  started: number
  waitingApproval: number
  collecting: number
  upToDate: number
  failed: number
  agentIds: string[]
}

export async function getFlywheelSnapshot(agentId: string): Promise<FlywheelSnapshot> {
  const [
    activeCases,
    pendingCandidates,
    pendingReleases,
    activeRuns,
    latestCase,
    latestVersion,
    latestRun,
  ] = await Promise.all([
    db.evaluationCase.count({ where: { agentId, status: 'active' } }),
    db.evaluationCandidate.count({ where: { agentId, status: 'pending' } }),
    db.evolutionRelease.count({
      where: { agentId, status: 'pending_approval' },
    }),
    db.evolutionRun.count({
      where: {
        agentId,
        status: { in: Array.from(ACTIVE_RUN_STATUSES) },
      },
    }),
    db.evaluationCase.findFirst({
      where: { agentId, status: 'active' },
      orderBy: { datasetVersion: 'desc' },
      select: { datasetVersion: true },
    }),
    db.agentVersion.findFirst({
      where: { agentId },
      orderBy: { version: 'desc' },
      select: { version: true },
    }),
    db.evolutionRun.findFirst({
      where: { agentId },
      orderBy: { updatedAt: 'desc' },
      select: {
        id: true,
        status: true,
        datasetVersion: true,
        baselineVersion: true,
        updatedAt: true,
      },
    }),
  ])
  return {
    activeCases,
    pendingCandidates,
    pendingReleases,
    activeRuns,
    datasetVersion: latestCase?.datasetVersion || 0,
    baselineVersion: latestVersion?.version || 0,
    latestRun: latestRun
      ? {
          ...latestRun,
          datasetVersion: latestRun.datasetVersion ?? null,
        }
      : null,
  }
}

export async function getFlywheelDecision(
  agentId: string,
  budget: EvolutionBudget = DEFAULT_EVOLUTION_BUDGET
): Promise<{ snapshot: FlywheelSnapshot; decision: ReturnType<typeof evaluateEvolutionFlywheelWithMoonBit> }> {
  const snapshot = await getFlywheelSnapshot(agentId)
  const decision = evaluateEvolutionFlywheelWithMoonBit({
    ...snapshot,
    minimumCases: budget.minimumCases,
    latestRunDatasetVersion: snapshot.latestRun?.datasetVersion ?? -1,
    latestRunBaselineVersion: snapshot.latestRun?.baselineVersion ?? -1,
    latestRunStatus: snapshot.latestRun?.status ?? '',
  })
  return { snapshot, decision }
}

export async function advanceEvolutionFlywheel(
  agentId: string,
  actor = ''
): Promise<FlywheelAdvanceResult> {
  const { snapshot, decision } = await getFlywheelDecision(agentId)
  if (decision.action !== 'start_run' && decision.action !== 'retry') {
    return { snapshot, decision, run: null }
  }

  const latest = snapshot.latestRun
  const retryingFailedRun = decision.action === 'retry'
  const retryAllowed = latest ? Date.now() - latest.updatedAt.getTime() >= FAILURE_RETRY_INTERVAL_MS : true
  if (retryingFailedRun && !retryAllowed) {
    return { snapshot, decision, run: null }
  }

  const snapshotKey = `flywheel:${agentId}:dataset-${snapshot.datasetVersion}:baseline-${snapshot.baselineVersion}`
  const idempotencyKey = decision.action === 'retry'
    ? `${snapshotKey}:retry:${Math.floor(Date.now() / FAILURE_RETRY_INTERVAL_MS)}`
    : snapshotKey
  const result = await createEvolutionRun(
    agentId,
    'automatic',
    DEFAULT_EVOLUTION_BUDGET,
    actor || 'evolution-flywheel',
    idempotencyKey
  )
  if (result.status === 'budget_exhausted' || result.status === 'insufficient_evidence') {
    return { snapshot, decision, run: null }
  }
  const executed = await executeEvolutionRun(agentId, result.run.id, actor || 'evolution-flywheel')
  logger.info('RSI 数据飞轮已完成一轮自动评测', {
    agentId,
    runId: result.run.id,
    status: executed.status,
    reviewBacklog: decision.reviewBacklog,
  })
  return {
    snapshot,
    decision,
    run: { id: result.run.id, status: executed.status, executed: executed.executed },
  }
}

export async function evaluateEvolutionFlywheelForAgents(): Promise<FlywheelAgentSweepResult> {
  const candidates = await db.agent.findMany({
    where: {
      status: 'active',
      OR: [
        { evolutionRuns: { some: {} } },
        { evaluationCases: { some: { status: 'active' } } },
        { evaluationCandidates: { some: { status: 'pending' } } },
      ],
    },
    select: { id: true },
    orderBy: { updatedAt: 'desc' },
    take: 20,
  })
  const result: FlywheelAgentSweepResult = {
    evaluated: candidates.length,
    started: 0,
    waitingApproval: 0,
    collecting: 0,
    upToDate: 0,
    failed: 0,
    agentIds: [],
  }
  for (const agent of candidates) {
    try {
      const advanced = await advanceEvolutionFlywheel(agent.id)
      if (advanced.run) result.started += 1
      if (advanced.decision.action === 'await_approval') result.waitingApproval += 1
      if (advanced.decision.action === 'collect_cases') result.collecting += 1
      if (advanced.decision.action === 'up_to_date') result.upToDate += 1
      result.agentIds.push(agent.id)
    } catch (error) {
      result.failed += 1
      logger.warn('RSI 数据飞轮单智能体推进失败', {
        agentId: agent.id,
        error: (error as Error).message,
      })
    }
  }
  return result
}
