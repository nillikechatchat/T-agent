import { db } from '@/lib/db'
import { selectCurriculumTarget } from '@/lib/evolution/curriculum'
import { DEFAULT_EVOLUTION_BUDGET, type EvolutionBudget } from '@/lib/evolution/types'

export async function createEvolutionRun(agentId: string, trigger: 'automatic' | 'manual', budget: EvolutionBudget = DEFAULT_EVOLUTION_BUDGET) {
  const since = new Date(Date.now() - budget.windowMinutes * 60_000)
  const recent = await db.evolutionRun.count({ where: { agentId, createdAt: { gte: since } } })
  if (recent >= budget.maxRunsPerWindow) return { status: 'budget_exhausted' as const, run: null }
  const target = await selectCurriculumTarget(agentId, budget)
  if (!target) return { status: 'insufficient_evidence' as const, run: null }
  const baseline = await db.agentVersion.findFirst({ where: { agentId }, orderBy: { version: 'desc' } })
  const run = await db.evolutionRun.create({
    data: {
      agentId, trigger, targetCategory: target.category, baselineVersion: baseline?.version || 0,
      datasetVersion: target.datasetVersion, budget: JSON.stringify(budget), status: 'running', startedAt: new Date(),
    },
  })
  return { status: 'running' as const, run }
}

export async function createEvolutionCandidate(runId: string, config: unknown, changeSummary: string) {
  const run = await db.evolutionRun.findUnique({ where: { id: runId } })
  if (!run) return null
  const { guardEvolutionCandidate } = await import('@/lib/evolution/candidate-policy-guard')
  const policy = await guardEvolutionCandidate(run.agentId, config)
  return db.evolutionCandidate.create({
    data: { runId, parentVersion: run.baselineVersion, changeSummary, config: JSON.stringify(config), policyResult: JSON.stringify(policy), status: policy.allowed ? 'pending' : 'rejected_by_policy' },
  })
}
