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
    take: 200,
  })
  if (cases.length < budget.minimumCases) return null
  const latestEvaluations = await db.evolutionEvaluation.findMany({
    where: { caseId: { in: cases.map((evaluationCase) => evaluationCase.id) } },
    orderBy: { createdAt: 'desc' },
    select: { caseId: true, score: true },
    take: 2000,
  })
  const latestScoreByCase = new Map<string, number>()
  for (const evaluation of latestEvaluations) {
    if (!latestScoreByCase.has(evaluation.caseId)) latestScoreByCase.set(evaluation.caseId, evaluation.score)
  }
  const categoryScores = new Map<string, { scores: number[]; version: number }>()
  for (const evaluationCase of cases) {
    const entry = categoryScores.get(evaluationCase.category) || { scores: [], version: evaluationCase.datasetVersion }
    entry.scores.push(latestScoreByCase.get(evaluationCase.id) ?? 0)
    entry.version = Math.max(entry.version, evaluationCase.datasetVersion)
    categoryScores.set(evaluationCase.category, entry)
  }
  const datasetVersion = Math.max(...cases.map((evaluationCase) => evaluationCase.datasetVersion))
  const ranked = [...categoryScores.entries()]
    .filter(([, value]) => value.scores.length >= budget.minimumCases)
    .map(([category, value]) => ({ category, sampleCount: value.scores.length, averageScore: value.scores.reduce((sum, score) => sum + score, 0) / value.scores.length, datasetVersion }))
    .sort((a, b) => a.averageScore - b.averageScore || b.sampleCount - a.sampleCount || a.category.localeCompare(b.category))
  return ranked[0] || null
}
