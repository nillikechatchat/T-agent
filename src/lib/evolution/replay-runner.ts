// ====================================================
// Eval Replay Harness：评估案例回放与断言运行器
// 在发布候选配置（prompt/技能/路由）前，重放历史评估案例
// 并按确定性断言打分，产出回归报告。
// ====================================================

import { db } from '@/lib/db'

export interface ReplayAssertion {
  type: 'contains' | 'not_contains' | 'regex' | 'max_tokens' | 'max_latency_ms'
  value: string | number
  weight?: number
}

export interface ReplayCaseResult {
  caseId: string
  category: string
  passed: boolean
  score: number
  failures: string[]
  outputPreview: string
  latencyMs: number
  tokensUsed: number
}

export interface ReplayRunReport {
  totalCases: number
  passedCases: number
  passRate: number
  avgScore: number
  results: ReplayCaseResult[]
}

export type ReplayExecutor = (_input: string, _context: { agentId: string; category: string; caseId: string; riskLevel: string }) => Promise<{
  output: string
  tokensUsed?: number
  latencyMs?: number
}>

export function parseAssertions(raw: string): ReplayAssertion[] {
  try {
    const parsed = JSON.parse(raw || '[]')
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (item): item is ReplayAssertion =>
        item && typeof item === 'object' && typeof (item as ReplayAssertion).type === 'string'
    )
  } catch {
    return []
  }
}

export function evaluateAssertions(
  output: string,
  stats: { tokensUsed: number; latencyMs: number },
  assertions: ReplayAssertion[]
): { passed: boolean; score: number; failures: string[] } {
  if (assertions.length === 0) return { passed: true, score: 1, failures: [] }

  let weightSum = 0
  let earned = 0
  const failures: string[] = []

  for (const assertion of assertions) {
    const weight = assertion.weight ?? 1
    weightSum += weight
    let ok = false
    switch (assertion.type) {
      case 'contains':
        ok = output.includes(String(assertion.value))
        break
      case 'not_contains':
        ok = !output.includes(String(assertion.value))
        break
      case 'regex':
        try {
          ok = new RegExp(String(assertion.value), 'i').test(output)
        } catch {
          ok = false
        }
        break
      case 'max_tokens':
        ok = stats.tokensUsed <= Number(assertion.value)
        break
      case 'max_latency_ms':
        ok = stats.latencyMs <= Number(assertion.value)
        break
      default:
        ok = true
    }
    if (ok) {
      earned += weight
    } else {
      failures.push(`${assertion.type}: ${assertion.value}`)
    }
  }

  const score = weightSum > 0 ? earned / weightSum : 1
  return { passed: failures.length === 0, score, failures }
}

export async function runEvaluationReplay(options: {
  agentId: string
  executor: ReplayExecutor
  category?: string
  limit?: number
}): Promise<ReplayRunReport> {
  const cases = await db.evaluationCase.findMany({
    where: { agentId: options.agentId, ...(options.category ? { category: options.category } : {}) },
    orderBy: { createdAt: 'desc' },
    take: Math.max(1, options.limit ?? 50),
  })

  const results: ReplayCaseResult[] = []
  for (const evaluationCase of cases) {
    const assertions = parseAssertions(evaluationCase.assertions)
    const startedAt = Date.now()
    try {
      const executed = await options.executor(evaluationCase.input, {
        agentId: options.agentId,
        category: evaluationCase.category,
        caseId: evaluationCase.id,
        riskLevel: evaluationCase.riskLevel,
      })
      const latencyMs = executed.latencyMs ?? Date.now() - startedAt
      const tokensUsed = executed.tokensUsed ?? Math.ceil((evaluationCase.input.length + executed.output.length) / 4)
      const verdict = evaluateAssertions(executed.output, { tokensUsed, latencyMs }, assertions)
      results.push({
        caseId: evaluationCase.id,
        category: evaluationCase.category,
        passed: verdict.passed,
        score: verdict.score,
        failures: verdict.failures,
        outputPreview: executed.output.slice(0, 300),
        latencyMs,
        tokensUsed,
      })
    } catch (error) {
      results.push({
        caseId: evaluationCase.id,
        category: evaluationCase.category,
        passed: false,
        score: 0,
        failures: [`executor_error: ${(error as Error).message}`],
        outputPreview: '',
        latencyMs: Date.now() - startedAt,
        tokensUsed: 0,
      })
    }
  }

  const passedCases = results.filter((item) => item.passed).length
  return {
    totalCases: results.length,
    passedCases,
    passRate: results.length > 0 ? passedCases / results.length : 0,
    avgScore: results.length > 0 ? results.reduce((sum, item) => sum + item.score, 0) / results.length : 0,
    results,
  }
}
