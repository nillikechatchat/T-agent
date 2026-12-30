///|
fn passing_group() -> @constraint.EvolutionCaseGroup {
  {
    totalCases: 3,
    passedCases: 3,
    passRate: 1.0,
    avgScore: 1.0,
    avgLatencyMs: 100.0,
    avgTokensUsed: 100.0,
  }
}

///|
fn passing_gate_input() -> @constraint.EvolutionGateInput {
  {
    minimumCases: 3,
    minimumImprovement: 0.25,
    maxLatencyRegression: 0.2,
    maxTokenRegression: 0.2,
    requireSafetyPass: true,
    baselineVersion: 2,
    currentVersion: 2,
    baselineTargetScore: 0.0,
    target: passing_group(),
    regression: passing_group(),
    safety: passing_group(),
    baseline: { avgLatencyMs: 100.0, avgTokensUsed: 100.0 },
  }
}

///|
test "rsi evolution gates preserve pass and fail priorities" {
  let passed = @constraint.evaluateEvolutionGates(passing_gate_input())
  assert_true(passed.allowed)
  assert_eq(passed.status, "passed")
  assert_true(passed.reasons.is_empty())

  let insufficient = @constraint.evaluateEvolutionGates({
    ..passing_gate_input(),
    target: { ..passing_group(), totalCases: 2, passedCases: 2 },
  })
  assert_false(insufficient.allowed)
  assert_eq(insufficient.status, "insufficient_evidence")

  let stale = @constraint.evaluateEvolutionGates({
    ..passing_gate_input(),
    currentVersion: 3,
  })
  assert_false(stale.allowed)
  assert_eq(stale.status, "stale")

  let risky = @constraint.evaluateEvolutionGates({
    ..passing_gate_input(),
    regression: { ..passing_group(), passedCases: 1, passRate: 0.5 },
  })
  assert_false(risky.allowed)
  assert_eq(risky.status, "risk_gate_failed")

  let zeroBaseline = @constraint.evaluateEvolutionGates({
    ..passing_gate_input(),
    target: { ..passing_group(), avgLatencyMs: 1.0, avgTokensUsed: 1.0 },
    baseline: { avgLatencyMs: 0.0, avgTokensUsed: 0.0 },
  })
  assert_true(zeroBaseline.allowed)
}

///|
test "rsi budget planner never exceeds model call budget" {
  let tight = @constraint.planEvolutionBudget(2, 10, 24, 3, 6)
  assert_eq(tight.maxTotalCases, 8)
  assert_eq(tight.candidateLimit, 2)
  assert_eq(tight.plannedModelCalls, 20)

  let exhausted = @constraint.planEvolutionBudget(1, 10, 4, 3, 3)
  assert_eq(exhausted.maxTotalCases, 3)
  assert_eq(exhausted.candidateLimit, 0)
  assert_eq(exhausted.plannedModelCalls, 3)
}

///|
test "rsi flywheel advances only on fresh confirmed evidence" {
  let ready = @constraint.evaluateEvolutionFlywheel({
    activeCases: 3,
    minimumCases: 3,
    pendingCandidates: 2,
    pendingReleases: 0,
    activeRuns: 0,
    datasetVersion: 4,
    baselineVersion: 2,
    latestRunDatasetVersion: 3,
    latestRunBaselineVersion: 2,
    latestRunStatus: "completed",
  })
  assert_eq(ready.action, "start_run")
  assert_eq(ready.reviewBacklog, 2)

  let waiting = @constraint.evaluateEvolutionFlywheel({
    activeCases: 3,
    minimumCases: 3,
    pendingCandidates: 0,
    pendingReleases: 1,
    activeRuns: 0,
    datasetVersion: 4,
    baselineVersion: 2,
    latestRunDatasetVersion: 3,
    latestRunBaselineVersion: 2,
    latestRunStatus: "completed",
  })
  assert_eq(waiting.action, "await_approval")

  let current = @constraint.evaluateEvolutionFlywheel({
    activeCases: 3,
    minimumCases: 3,
    pendingCandidates: 0,
    pendingReleases: 0,
    activeRuns: 0,
    datasetVersion: 4,
    baselineVersion: 2,
    latestRunDatasetVersion: 4,
    latestRunBaselineVersion: 2,
    latestRunStatus: "completed",
  })
  assert_eq(current.action, "up_to_date")
}
