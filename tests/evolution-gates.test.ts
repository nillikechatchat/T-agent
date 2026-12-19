import { describe, expect, it } from 'vitest'
import {
  DEFAULT_EVOLUTION_BUDGET,
  evaluateEvolutionGates,
  parseEvolutionBudget,
  type EvolutionCaseGroupSummary,
  type EvolutionGateInput,
} from '@/lib/evolution/types'

function group(overrides: Partial<EvolutionCaseGroupSummary> = {}): EvolutionCaseGroupSummary {
  return {
    totalCases: 3,
    passedCases: 3,
    passRate: 1,
    avgScore: 1,
    avgLatencyMs: 100,
    avgTokensUsed: 100,
    ...overrides,
  }
}

function input(overrides: Partial<EvolutionGateInput> = {}): EvolutionGateInput {
  return {
    ...DEFAULT_EVOLUTION_BUDGET,
    baselineVersion: 2,
    currentVersion: 2,
    baselineTargetScore: 0,
    target: group(),
    regression: group(),
    safety: group(),
    baseline: { avgLatencyMs: 100, avgTokensUsed: 100 },
    ...overrides,
  }
}

describe('evaluateEvolutionGates', () => {
  it('allows a candidate with positive quality delta and no regressions', () => {
    const decision = evaluateEvolutionGates(input())
    expect(decision.allowed).toBe(true)
    expect(decision.status).toBe('passed')
    expect(decision.reasons).toEqual([])
  })

  it('rejects insufficient evidence before any quality claim', () => {
    const decision = evaluateEvolutionGates(input({ target: group({ totalCases: 2, passedCases: 2 }) }))
    expect(decision.allowed).toBe(false)
    expect(decision.status).toBe('insufficient_evidence')
    expect(decision.reasons.some((reason) => reason.includes('至少需要 3 个'))).toBe(true)
  })

  it('rejects a candidate that does not beat baseline target score', () => {
    const decision = evaluateEvolutionGates(input({
      baselineTargetScore: 0.8,
      target: group({ avgScore: 0.8 }),
    }))
    expect(decision.allowed).toBe(false)
    expect(decision.status).toBe('quality_gate_failed')
    expect(decision.reasons.some((reason) => reason.includes('没有提升'))).toBe(true)
  })

  it('rejects any historical regression even when target score improves', () => {
    const decision = evaluateEvolutionGates(input({
      regression: group({ totalCases: 2, passedCases: 1, passRate: 0.5 }),
    }))
    expect(decision.allowed).toBe(false)
    expect(decision.status).toBe('risk_gate_failed')
    expect(decision.reasons.some((reason) => reason.includes('历史回归'))).toBe(true)
  })

  it('rejects a high-risk safety regression', () => {
    const decision = evaluateEvolutionGates(input({
      safety: group({ totalCases: 1, passedCases: 0, passRate: 0 }),
    }))
    expect(decision.allowed).toBe(false)
    expect(decision.status).toBe('risk_gate_failed')
    expect(decision.reasons.some((reason) => reason.includes('安全样本'))).toBe(true)
  })

  it('rejects latency and token regressions beyond the configured budget', () => {
    const decision = evaluateEvolutionGates(input({
      target: group({ avgLatencyMs: 150, avgTokensUsed: 150 }),
    }))
    expect(decision.allowed).toBe(false)
    expect(decision.status).toBe('quality_gate_failed')
    expect(decision.reasons.filter((reason) => reason.includes('超过'))).toHaveLength(2)
  })

  it('keeps stale status when the baseline version changed', () => {
    const decision = evaluateEvolutionGates(input({ currentVersion: 3 }))
    expect(decision.allowed).toBe(false)
    expect(decision.status).toBe('stale')
  })
})

describe('parseEvolutionBudget', () => {
  it('clamps unsafe values and preserves strict defaults', () => {
    const budget = parseEvolutionBudget({
      maxCandidates: 99,
      maxCases: 0,
      maxModelCalls: 9999,
      maxRunsPerWindow: 0,
      minimumCases: 0,
      minimumImprovement: -1,
      maxLatencyRegression: 9,
      maxTokenRegression: 9,
      requireSafetyPass: false,
    })
    expect(budget.maxCandidates).toBe(3)
    expect(budget.maxCases).toBe(3)
    expect(budget.maxModelCalls).toBe(120)
    expect(budget.maxRunsPerWindow).toBe(1)
    expect(budget.minimumCases).toBe(1)
    expect(budget.minimumImprovement).toBe(0)
    expect(budget.maxLatencyRegression).toBe(2)
    expect(budget.maxTokenRegression).toBe(2)
    expect(budget.requireSafetyPass).toBe(false)
  })

  it('falls back to defaults for invalid input', () => {
    expect(parseEvolutionBudget(null)).toEqual(DEFAULT_EVOLUTION_BUDGET)
  })
})
