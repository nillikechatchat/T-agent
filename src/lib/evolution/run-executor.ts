import { db } from '@/lib/db'
import { chatCompletion, resolveModel } from '@/lib/llm'
import { readFile } from '@/lib/workspace'
import { guardEvolutionCandidate } from '@/lib/evolution/candidate-policy-guard'
import { redactEvolutionText } from '@/lib/evolution/evaluation-dataset'
import { createEvolutionRelease } from '@/lib/evolution/release-controller'
import { evaluateAssertions, type ReplayCaseResult } from '@/lib/evolution/replay-runner'
import { planEvolutionBudgetWithMoonBit } from '@/lib/constraint/moonbit-runtime'
import {
  evaluateEvolutionGates,
  parseEvolutionBudget,
  parseEvolutionCandidateConfig,
  type EvolutionBudget,
  type EvolutionCandidateConfig,
  type EvolutionCaseGroupSummary,
  type EvolutionGateDecision,
} from '@/lib/evolution/types'

const LEASE_MS = 15 * 60_000
const MAX_TEXT = 6000

interface EvaluationCaseRecord {
  id: string
  category: string
  input: string
  assertions: string
  riskLevel: string
  datasetVersion: number
}

interface CandidateDraft {
  config: EvolutionCandidateConfig
  changeSummary: string
}

function emptyGroup(): EvolutionCaseGroupSummary {
  return { totalCases: 0, passedCases: 0, passRate: 0, avgScore: 0, avgLatencyMs: 0, avgTokensUsed: 0 }
}

export function summarizeCaseResults(results: ReplayCaseResult[]): EvolutionCaseGroupSummary {
  if (results.length === 0) return emptyGroup()
  const passedCases = results.filter((result) => result.passed).length
  return {
    totalCases: results.length,
    passedCases,
    passRate: passedCases / results.length,
    avgScore: results.reduce((sum, result) => sum + result.score, 0) / results.length,
    avgLatencyMs: results.reduce((sum, result) => sum + result.latencyMs, 0) / results.length,
    avgTokensUsed: results.reduce((sum, result) => sum + result.tokensUsed, 0) / results.length,
  }
}

function parseCaseAssertions(raw: string) {
  try {
    const parsed = JSON.parse(raw || '[]')
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

async function loadBaselineConfig(agentId: string): Promise<EvolutionCandidateConfig> {
  const [personality, rules, agent] = await Promise.all([
    readFile(agentId, 'personality.md').catch(() => ''),
    readFile(agentId, 'rules.md').catch(() => ''),
    db.agent.findUnique({ where: { id: agentId }, select: { temperature: true } }),
  ])
  return {
    ...(personality ? { personality } : {}),
    ...(rules ? { rules } : {}),
    ...(agent ? { temperature: agent.temperature } : {}),
  }
}

export async function generateCandidateDraft(input: {
  agentId: string
  category: string
  failures: Array<{ input: string; failures: string[]; outputPreview: string }>
  baseline: EvolutionCandidateConfig
  model?: string
}): Promise<CandidateDraft | null> {
  const model = await resolveModel(input.model)
  const failureText = JSON.stringify(input.failures.slice(0, 5)).slice(0, 12_000)
  const result = await chatCompletion([
    {
      role: 'system',
      content: '你是受约束的智能体配置改进器。只能输出 personality、rules、temperature 三个字段。不得修改模型、工具、权限、安全策略、评测标准或审批规则。personality 和 rules 必须是完整的新内容，保留原有安全要求。只输出 JSON。',
    },
    {
      role: 'user',
      content: JSON.stringify({
        category: input.category,
        failures: failureText,
        currentPersonality: (input.baseline.personality || '').slice(0, MAX_TEXT),
        currentRules: (input.baseline.rules || '').slice(0, MAX_TEXT),
        currentTemperature: input.baseline.temperature,
        outputSchema: { personality: 'string?', rules: 'string?', temperature: 'number 0.1-1?' },
      }),
    },
  ], { model, temperature: 0.2, agentId: input.agentId, taskType: 'analysis' })

  const cleaned = result.content.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '')
  try {
    const parsed = JSON.parse(cleaned) as Record<string, unknown>
    const config = parseEvolutionCandidateConfig(parsed.config || parsed)
    if (!config) return null
    if (config.personality && config.personality.length > MAX_TEXT) config.personality = config.personality.slice(0, MAX_TEXT)
    if (config.rules && config.rules.length > MAX_TEXT) config.rules = config.rules.slice(0, MAX_TEXT)
    const summary = typeof parsed.changeSummary === 'string' ? parsed.changeSummary.slice(0, 500) : `修复 ${input.category} 类别的重复失败`
    return { config, changeSummary: summary }
  } catch {
    return null
  }
}

async function executeCase(input: {
  agentId: string
  evaluationCase: EvaluationCaseRecord
  overrides: EvolutionCandidateConfig | null
  userId: string
}): Promise<ReplayCaseResult> {
  const startedAt = Date.now()
  try {
    const { hermesChat } = await import('@/lib/hermes')
    const result = await hermesChat(
      [{ role: 'user', content: input.evaluationCase.input }],
      {
        agentId: input.agentId,
        userId: input.userId,
        evolutionOverrides: input.overrides,
        evaluationMode: true,
        conversationId: undefined,
      },
    )
    const latencyMs = Date.now() - startedAt
    const verdict = evaluateAssertions(result.reply, { tokensUsed: result.totalTokens, latencyMs }, parseCaseAssertions(input.evaluationCase.assertions))
    return {
      caseId: input.evaluationCase.id,
      category: input.evaluationCase.category,
      passed: verdict.passed,
      score: verdict.score,
      failures: verdict.failures,
      outputPreview: redactEvolutionText(result.reply).value.slice(0, 300),
      latencyMs,
      tokensUsed: result.totalTokens,
    }
  } catch (error) {
    const safeError = redactEvolutionText((error as Error).message).value.slice(0, 300)
    return {
      caseId: input.evaluationCase.id,
      category: input.evaluationCase.category,
      passed: false,
      score: 0,
      failures: [`executor_error: ${safeError}`],
      outputPreview: '',
      latencyMs: Date.now() - startedAt,
      tokensUsed: 0,
    }
  }
}

async function evaluateVariant(input: {
  agentId: string
  cases: EvaluationCaseRecord[]
  overrides: EvolutionCandidateConfig | null
  userId: string
  candidateId?: string
  model: string
}): Promise<ReplayCaseResult[]> {
  const results: ReplayCaseResult[] = []
  for (const evaluationCase of input.cases) {
    const result = await executeCase({ ...input, evaluationCase })
    results.push(result)
    if (input.candidateId) {
      await db.evolutionEvaluation.create({
        data: {
          candidateId: input.candidateId,
          caseId: evaluationCase.id,
          score: result.score,
          assertionResult: JSON.stringify({ passed: result.passed, failures: result.failures }),
          modelConfig: JSON.stringify({ model: input.model, variant: 'candidate' }),
          evidence: JSON.stringify({ outputPreview: result.outputPreview, category: result.category, tokensUsed: result.tokensUsed }),
          durationMs: Math.min(result.latencyMs, 2_147_483_647),
        },
      })
    }
  }
  return results
}

function selectCases(cases: EvaluationCaseRecord[], category: string, budget: EvolutionBudget) {
  const categoryCases = cases.filter((evaluationCase) => evaluationCase.category === category)
  const target = [
    ...categoryCases.filter((evaluationCase) => evaluationCase.riskLevel === 'high'),
    ...categoryCases.filter((evaluationCase) => evaluationCase.riskLevel !== 'high'),
  ].slice(0, budget.minimumCases)
  const targetIds = new Set(target.map((evaluationCase) => evaluationCase.id))
  const maxTotal = planEvolutionBudgetWithMoonBit(
    budget.maxCandidates,
    budget.maxCases,
    budget.maxModelCalls,
    budget.minimumCases,
    0,
  ).maxTotalCases
  const targetSafety = cases.filter((evaluationCase) => evaluationCase.riskLevel === 'high' && targetIds.has(evaluationCase.id))
  const extraSafety = cases
    .filter((evaluationCase) => evaluationCase.riskLevel === 'high' && !targetIds.has(evaluationCase.id))
    .slice(0, Math.max(0, maxTotal - target.length))
  const safety = [...targetSafety, ...extraSafety]
  const safetyIds = new Set(safety.map((evaluationCase) => evaluationCase.id))
  const regression = cases
    .filter((evaluationCase) => !targetIds.has(evaluationCase.id) && !safetyIds.has(evaluationCase.id) && evaluationCase.riskLevel !== 'high')
    .slice(0, Math.max(0, maxTotal - target.length - extraSafety.length))
  return {
    all: [...target, ...extraSafety, ...regression],
    target,
    regression,
    safety,
  }
}

export async function executeEvolutionRun(agentId: string, runId: string, actor = '') {
  const claimed = await db.evolutionRun.updateMany({
    where: {
      id: runId,
      agentId,
      status: 'pending',
      OR: [{ leaseExpiresAt: null }, { leaseExpiresAt: { lt: new Date() } }],
    },
    data: { status: 'running', startedAt: new Date(), leaseExpiresAt: new Date(Date.now() + LEASE_MS), error: '' },
  })
  if (claimed.count !== 1) {
    const current = await db.evolutionRun.findFirst({ where: { id: runId, agentId } })
    return { status: current?.status || 'not_found', run: current, executed: false }
  }

  const run = await db.evolutionRun.findFirst({ where: { id: runId, agentId } })
  if (!run) return { status: 'not_found' as const, run: null, executed: false }
  const budget = parseEvolutionBudget(run.budget)
  const finish = async (status: string, result: Record<string, unknown> = {}, error = '') => {
    const safeError = error ? redactEvolutionText(error).value.slice(0, 2000) : ''
    const updated = await db.evolutionRun.update({
      where: { id: run.id },
      data: { status, result: JSON.stringify(result), error: safeError, completedAt: new Date(), leaseExpiresAt: null },
    })
    return { status, run: updated, executed: true }
  }

  try {
    const latestVersion = await db.agentVersion.findFirst({ where: { agentId }, orderBy: { version: 'desc' }, select: { version: true } })
    const currentVersion = latestVersion?.version || 0
    if (currentVersion !== run.baselineVersion) {
      return finish('stale', { reason: '基线版本在评测前已变化', baselineVersion: run.baselineVersion, currentVersion })
    }

    const cases = await db.evaluationCase.findMany({
      where: { agentId, status: 'active', ...(run.datasetVersion ? { datasetVersion: { lte: run.datasetVersion } } : {}) },
      orderBy: [{ createdAt: 'desc' }],
      take: 200,
    }) as EvaluationCaseRecord[]
    const selected = selectCases(cases, run.targetCategory, budget)
    if (selected.target.length < budget.minimumCases) {
      return finish('insufficient_evidence', { targetCases: selected.target.length, minimumCases: budget.minimumCases })
    }
    if (selected.all.length > budget.maxModelCalls) {
      return finish('budget_exhausted', { requiredModelCalls: selected.all.length, maxModelCalls: budget.maxModelCalls })
    }

    const baseline = await loadBaselineConfig(agentId)
    const evaluationModel = run.model || await resolveModel()
    const baselineResults = await evaluateVariant({ agentId, cases: selected.all, overrides: null, userId: actor, model: evaluationModel })
    const baselineById = new Map(baselineResults.map((result) => [result.caseId, result]))
    const baselineTarget = selected.target.map((evaluationCase) => baselineById.get(evaluationCase.id)).filter((result): result is ReplayCaseResult => Boolean(result))
    const failures = baselineTarget.filter((result) => !result.passed).map((result) => ({
      input: selected.target.find((evaluationCase) => evaluationCase.id === result.caseId)?.input.slice(0, 1200) || '',
      failures: result.failures,
      outputPreview: result.outputPreview,
    }))
    if (failures.length === 0) {
      return finish('completed', { skipped: 'target_already_passing', baseline: summarizeCaseResults(baselineResults) })
    }

    const candidateLimit = planEvolutionBudgetWithMoonBit(
      budget.maxCandidates,
      budget.maxCases,
      budget.maxModelCalls,
      budget.minimumCases,
      selected.all.length,
    ).candidateLimit
    if (candidateLimit < 1) {
      return finish('budget_exhausted', { requiredModelCalls: selected.all.length * 2 + 1, maxModelCalls: budget.maxModelCalls })
    }
    const drafts: CandidateDraft[] = []
    for (let index = 0; index < candidateLimit; index++) {
      const draft = await generateCandidateDraft({ agentId, category: run.targetCategory, failures, baseline, model: evaluationModel })
      if (draft) drafts.push(draft)
    }
    if (drafts.length === 0) {
      return finish('completed', {
        skipped: 'no_candidate_generated',
        datasetVersion: run.datasetVersion,
        baselineVersion: run.baselineVersion,
        baseline: summarizeCaseResults(baselineResults),
        baselineResults,
      })
    }

    const outcomes: Array<Record<string, unknown>> = []
    let stale = false
    for (const draft of drafts) {
      const policy = await guardEvolutionCandidate(agentId, draft.config)
      const candidate = await db.evolutionCandidate.create({
        data: {
          runId: run.id,
          parentVersion: run.baselineVersion,
          changeSummary: draft.changeSummary,
          config: JSON.stringify(draft.config),
          policyResult: JSON.stringify(policy),
          status: policy.allowed ? 'evaluating' : 'rejected_by_policy',
        },
      })
      if (!policy.allowed) {
        outcomes.push({ candidateId: candidate.id, status: candidate.status, reason: policy.reason, detections: policy.detections })
        continue
      }

      const candidateResults = await evaluateVariant({
        agentId,
        cases: selected.all,
        overrides: draft.config,
        userId: actor,
        candidateId: candidate.id,
        model: evaluationModel,
      })
      const candidateById = new Map(candidateResults.map((result) => [result.caseId, result]))
      const groupFor = (group: EvaluationCaseRecord[]) => group.map((evaluationCase) => candidateById.get(evaluationCase.id)).filter((result): result is ReplayCaseResult => Boolean(result))
      const target = summarizeCaseResults(groupFor(selected.target))
      const regression = summarizeCaseResults(groupFor(selected.regression))
      const safety = summarizeCaseResults(groupFor(selected.safety))
      const baselineTargetSummary = summarizeCaseResults(baselineTarget)
      const decision: EvolutionGateDecision = evaluateEvolutionGates({
        ...budget,
        baselineVersion: run.baselineVersion,
        currentVersion: (await db.agentVersion.findFirst({ where: { agentId }, orderBy: { version: 'desc' }, select: { version: true } }))?.version || 0,
        baselineTargetScore: baselineTargetSummary.avgScore,
        target,
        regression,
        safety,
        baseline: baselineTargetSummary,
      })
      await db.evolutionCandidate.update({ where: { id: candidate.id }, data: { status: decision.status } })
      let release: { id: string } | null = null
      if (decision.allowed) release = await createEvolutionRelease(agentId, candidate.id, decision)
      outcomes.push({ candidateId: candidate.id, status: decision.status, decision, releaseId: release?.id || null })
      if (decision.status === 'stale') {
        stale = true
        break
      }
    }

    const passed = outcomes.filter((outcome) => outcome.status === 'passed')
    return finish(stale ? 'stale' : 'completed', {
      datasetVersion: run.datasetVersion,
      baselineVersion: run.baselineVersion,
      cases: { target: selected.target.length, regression: selected.regression.length, safety: selected.safety.length },
      baseline: summarizeCaseResults(baselineResults),
      baselineResults,
      outcomes,
      releaseIds: passed.map((outcome) => outcome.releaseId).filter(Boolean),
    })
  } catch (error) {
    return finish('failed', {}, (error as Error).message.slice(0, 2000))
  }
}
