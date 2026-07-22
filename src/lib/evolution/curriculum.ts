import { db } from '@/lib/db'
import type { EvolutionBudget } from '@/lib/evolution/types'

export interface CurriculumSelection {
  category: string
  sampleCount: number
  averageScore: number
  datasetVersion: number
}

export async function selectCurriculumTarget(agentId: string, budget: EvolutionBudget): Promise<CurriculumSelection | null> {
  const cases = await db.evaluationCase.findMany({
    where: { agentId, status: 'active' },
    orderBy: { createdAt: 'desc' },
    take: budget.maxCases,
  })
  if (cases.length < budget.minimumCases) return null
  const categoryScores = new Map<string, { scores: number[]; version: number }>()
  for (const evaluationCase of cases) {
    const latest = await db.evolutionEvaluation.findFirst({
      where: { caseId: evaluationCase.id, candidate: { run: { agentId } } },
      orderBy: { createdAt: 'desc' },
    })
    const entry = categoryScores.get(evaluationCase.category) || { scores: [], version: evaluationCase.datasetVersion }
    entry.scores.push(latest?.score ?? 0)
    entry.version = Math.max(entry.version, evaluationCase.datasetVersion)
    categoryScores.set(evaluationCase.category, entry)
  }
  const ranked = [...categoryScores.entries()]
    .filter(([, value]) => value.scores.length >= budget.minimumCases)
    .map(([category, value]) => ({ category, sampleCount: value.scores.length, averageScore: value.scores.reduce((sum, score) => sum + score, 0) / value.scores.length, datasetVersion: value.version }))
    .sort((a, b) => a.averageScore - b.averageScore || b.sampleCount - a.sampleCount || a.category.localeCompare(b.category))
  return ranked[0] || null
}
