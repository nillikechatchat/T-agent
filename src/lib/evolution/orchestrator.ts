import { db } from '@/lib/db'
import { selectCurriculumTarget } from '@/lib/evolution/curriculum'
import { DEFAULT_EVOLUTION_BUDGET, parseEvolutionBudget, type EvolutionBudget } from '@/lib/evolution/types'

export async function createEvolutionRun(agentId: string, trigger: 'automatic' | 'manual', budget: EvolutionBudget = DEFAULT_EVOLUTION_BUDGET, actor = '', idempotencyKey = '', model = '') {
  if (idempotencyKey) {
    const existing = await db.evolutionRun.findUnique({ where: { agentId_idempotencyKey: { agentId, idempotencyKey } } })
    if (existing) return { status: 'running' as const, run: existing, replayed: true as const }
  }
  const since = new Date(Date.now() - budget.windowMinutes * 60_000)
  const recent = await db.evolutionRun.count({ where: { agentId, createdAt: { gte: since } } })
  if (recent >= budget.maxRunsPerWindow) return { status: 'budget_exhausted' as const, run: null }
  const target = await selectCurriculumTarget(agentId, budget)
  if (!target) return { status: 'insufficient_evidence' as const, run: null }
  const baseline = await db.agentVersion.findFirst({ where: { agentId }, orderBy: { version: 'desc' } })
  try {
    const run = await db.evolutionRun.create({
      data: {
        agentId, trigger, targetCategory: target.category, baselineVersion: baseline?.version || 0,
        requestedBy: actor, idempotencyKey: idempotencyKey || null, datasetVersion: target.datasetVersion, model, budget: JSON.stringify(budget), status: 'pending',
      },
    })
    return { status: 'pending' as const, run, replayed: false as const }
  } catch (error) {
    if (idempotencyKey && (error as { code?: string }).code === 'P2002') {
      const existing = await db.evolutionRun.findUnique({ where: { agentId_idempotencyKey: { agentId, idempotencyKey } } })
      if (existing) return { status: 'running' as const, run: existing, replayed: true as const }
    }
    throw error
  }
}

export async function recoverInterruptedEvolutionRuns() {
  const now = new Date()
  return db.evolutionRun.updateMany({
    where: { status: 'running', OR: [{ leaseExpiresAt: null }, { leaseExpiresAt: { lt: now } }] },
    data: {
      status: 'failed',
      error: '执行租约已过期，运行已中断；请创建新的进化轮次',
      completedAt: now,
      leaseExpiresAt: null,
    },
  })
}

export { parseEvolutionBudget }

export async function createEvolutionCandidate(runId: string, config: unknown, changeSummary: string) {
  const run = await db.evolutionRun.findUnique({ where: { id: runId } })
  if (!run) return null
  const { guardEvolutionCandidate } = await import('@/lib/evolution/candidate-policy-guard')
  const policy = await guardEvolutionCandidate(run.agentId, config)
  return db.evolutionCandidate.create({
    data: { runId, parentVersion: run.baselineVersion, changeSummary, config: JSON.stringify(config), policyResult: JSON.stringify(policy), status: policy.allowed ? 'pending' : 'rejected_by_policy' },
  })
}
