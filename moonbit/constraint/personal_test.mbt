///|
test "personal weekly risk preserves drop, watch, and low-rate thresholds" {
  let sparse = @constraint.assessPersonalWeeklyRisk({
    currentDone: 0,
    currentSkipped: 1,
    previousDone: 3,
    previousSkipped: 0,
  })
  assert_eq(sparse.riskLevel, "none")
  assert_eq(sparse.reasonCode, "")
  assert_eq(sparse.completionRateDelta, -100)

  let drop = @constraint.assessPersonalWeeklyRisk({
    currentDone: 0,
    currentSkipped: 3,
    previousDone: 3,
    previousSkipped: 0,
  })
  assert_eq(drop.riskLevel, "risk")
  assert_eq(drop.reasonCode, "weekly_drop_risk")
  assert_eq(drop.currentCompletionRate, 0)
  assert_eq(drop.previousCompletionRate, 100)
  assert_eq(drop.completionRateDelta, -100)

  let watch = @constraint.assessPersonalWeeklyRisk({
    currentDone: 6,
    currentSkipped: 1,
    previousDone: 3,
    previousSkipped: 0,
  })
  assert_eq(watch.riskLevel, "watch")
  assert_eq(watch.reasonCode, "weekly_drop_watch")
  assert_eq(watch.currentCompletionRate, 86)
  assert_eq(watch.completionRateDelta, -14)

  let lowRate = @constraint.assessPersonalWeeklyRisk({
    currentDone: 1,
    currentSkipped: 2,
    previousDone: 0,
    previousSkipped: 0,
  })
  assert_eq(lowRate.riskLevel, "risk")
  assert_eq(lowRate.reasonCode, "low_completion_rate")
  assert_eq(lowRate.currentCompletionRate, 33)
  assert_eq(lowRate.completionRateDelta, 0)
}

///|
test "personal action ranking keeps priority dominance with stable tie breaks" {
  let ranked = @constraint.rankPersonalActions([
    { id: "low-urgent", priority: "low", staleMinutes: 1800, withinHour: true },
    { id: "medium-plain", priority: "medium", staleMinutes: 0, withinHour: false },
    { id: "high-new", priority: "high", staleMinutes: 0, withinHour: false },
    { id: "high-old", priority: "high", staleMinutes: 600, withinHour: false },
    { id: "high-soon", priority: "high", staleMinutes: 0, withinHour: true },
    { id: "urgent-plain", priority: "urgent", staleMinutes: 0, withinHour: false },
  ])
  assert_eq(ranked, [
    "urgent-plain",
    "high-soon",
    "high-old",
    "high-new",
    "medium-plain",
    "low-urgent",
  ])
}

///|
test "personal action ranking keeps original order for equal candidates" {
  let ranked = @constraint.rankPersonalActions([
    { id: "first", priority: "medium", staleMinutes: 0, withinHour: false },
    { id: "second", priority: "medium", staleMinutes: 0, withinHour: false },
    { id: "third", priority: "medium", staleMinutes: 0, withinHour: false },
  ])
  assert_eq(ranked, ["first", "second", "third"])
}

///|
test "personal daily plan adaptation lowers and raises within bounds" {
  let lowered = @constraint.adaptPersonalDailyPlan({
    density: "standard",
    focusMinutes: 50,
    doneCount: 1,
    skipCount: 3,
  })
  assert_eq(lowered.density, "concise")
  assert_eq(lowered.focusMinutes, 40)
  assert_true(lowered.applied)
  assert_eq(lowered.reason, "skip_streak")

  let raised = @constraint.adaptPersonalDailyPlan({
    density: "concise",
    focusMinutes: 50,
    doneCount: 3,
    skipCount: 1,
  })
  assert_eq(raised.density, "standard")
  assert_eq(raised.focusMinutes, 60)
  assert_true(raised.applied)
  assert_eq(raised.reason, "done_streak")

  let balanced = @constraint.adaptPersonalDailyPlan({
    density: "detailed",
    focusMinutes: 90,
    doneCount: 1,
    skipCount: 1,
  })
  assert_eq(balanced.density, "detailed")
  assert_eq(balanced.focusMinutes, 90)
  assert_false(balanced.applied)
  assert_eq(balanced.reason, "balanced")
}

///|
test "personal daily plan adaptation clamps density and focus floors and ceilings" {
  let atFloor = @constraint.adaptPersonalDailyPlan({
    density: "concise",
    focusMinutes: 20,
    doneCount: 0,
    skipCount: 4,
  })
  assert_eq(atFloor.density, "concise")
  assert_eq(atFloor.focusMinutes, 20)
  assert_true(atFloor.applied)

  let atCeiling = @constraint.adaptPersonalDailyPlan({
    density: "detailed",
    focusMinutes: 90,
    doneCount: 4,
    skipCount: 0,
  })
  assert_eq(atCeiling.density, "detailed")
  assert_eq(atCeiling.focusMinutes, 90)
  assert_true(atCeiling.applied)
}

///|
test "personal inbox push alerts rank urgent items and skip duplicates or archive actions" {
  let alerts = @constraint.selectPersonalInboxPushAlerts([
    {
      id: "a",
      priority: "high",
      source: "email",
      action: "",
      dueWithinHour: false,
      escalated: false,
      duplicate: false,
    },
    {
      id: "b",
      priority: "urgent",
      source: "webhook",
      action: "",
      dueWithinHour: false,
      escalated: false,
      duplicate: false,
    },
    {
      id: "c",
      priority: "medium",
      source: "email",
      action: "",
      dueWithinHour: true,
      escalated: true,
      duplicate: false,
    },
    {
      id: "d",
      priority: "high",
      source: "email",
      action: "archive",
      dueWithinHour: false,
      escalated: false,
      duplicate: false,
    },
    {
      id: "e",
      priority: "high",
      source: "email",
      action: "",
      dueWithinHour: false,
      escalated: false,
      duplicate: true,
    },
  ], 5)
  assert_eq(alerts.length(), 2)
  assert_eq(alerts[0].id, "b")
  assert_eq(alerts[0].reason, "urgent")
  assert_eq(alerts[1].id, "a")
  assert_eq(alerts[1].reason, "high_priority")
}

///|
test "personal inbox push alerts respect the limit and prioritize escalated due items" {
  let alerts = @constraint.selectPersonalInboxPushAlerts([
    {
      id: "a",
      priority: "high",
      source: "email",
      action: "",
      dueWithinHour: false,
      escalated: false,
      duplicate: false,
    },
    {
      id: "b",
      priority: "high",
      source: "email",
      action: "",
      dueWithinHour: true,
      escalated: true,
      duplicate: false,
    },
    {
      id: "c",
      priority: "urgent",
      source: "email",
      action: "",
      dueWithinHour: false,
      escalated: false,
      duplicate: false,
    },
  ], 2)
  assert_eq(alerts.length(), 2)
  assert_eq(alerts[0].id, "c")
  assert_eq(alerts[1].id, "b")
  assert_eq(alerts[1].reason, "escalated")
}

///|
test "personal triage push selects actionable high priority suggestions only" {
  let results = @constraint.selectPersonalTriagePushResults([
    { id: "a", priority: "medium", action: "reply", duplicate: false },
    { id: "b", priority: "high", action: "archive", duplicate: false },
    { id: "c", priority: "high", action: "reply", duplicate: false },
    { id: "d", priority: "urgent", action: "task", duplicate: false },
    { id: "e", priority: "urgent", action: "task", duplicate: true },
  ], 3)
  assert_eq(results.length(), 2)
  assert_eq(results[0].id, "d")
  assert_eq(results[0].reason, "task_suggested")
  assert_eq(results[1].id, "c")
  assert_eq(results[1].reason, "reply_suggested")
}

///|
test "personal patrol selects untriaged or stale candidates within limit" {
  let ids = @constraint.selectPersonalPatrolTriageIds([
    {
      id: "a",
      priority: "high",
      untriaged: false,
      stale: false,
      dueSoon: true,
    },
    {
      id: "b",
      priority: "medium",
      untriaged: true,
      stale: false,
      dueSoon: true,
    },
    {
      id: "c",
      priority: "urgent",
      untriaged: true,
      stale: false,
      dueSoon: false,
    },
    {
      id: "d",
      priority: "high",
      untriaged: false,
      stale: true,
      dueSoon: true,
    },
  ], 2)
  assert_eq(ids.length(), 2)
  assert_eq(ids[0], "c")
  assert_eq(ids[1], "d")
}

///|
test "personal patrol pending digest ranks reply, merge and task suggestions" {
  let results = @constraint.selectPersonalPatrolPending([
    { id: "a", priority: "low", action: "archive", duplicate: false, source: "email" },
    { id: "b", priority: "medium", action: "task", duplicate: false, source: "email" },
    { id: "c", priority: "urgent", action: "archive", duplicate: true, source: "email" },
    { id: "d", priority: "high", action: "reply", duplicate: false, source: "email" },
  ], 3)
  assert_eq(results.length(), 3)
  assert_eq(results[0].id, "c")
  assert_eq(results[0].reason, "merge_suggested")
  assert_eq(results[1].id, "d")
  assert_eq(results[1].reason, "reply_suggested")
  assert_eq(results[2].id, "b")
  assert_eq(results[2].reason, "task_suggested")
}

///|
test "personal patrol auto apply only selects allowed low-risk actions above threshold" {
  let ids = @constraint.selectPersonalPatrolAutoApply([
    { id: "a", priority: "medium", action: "archive", duplicate: false, source: "email" },
    { id: "b", priority: "urgent", action: "reply", duplicate: false, source: "email" },
    { id: "c", priority: "high", action: "task", duplicate: false, source: "matrix" },
    { id: "d", priority: "high", action: "archive", duplicate: true, source: "email" },
    { id: "e", priority: "low", action: "task", duplicate: false, source: "matrix" },
    { id: "f", priority: "urgent", action: "archive", duplicate: false, source: "email" },
    { id: "g", priority: "medium", action: "task", duplicate: false, source: "email" },
    { id: "h", priority: "medium", action: "task", duplicate: false, source: "matrix" },
  ],
    "medium",
    "medium",
    [{ source: "email", minPriority: "high" }],
    true,
    true,
    10,
  )
  assert_eq(ids.length(), 3)
  assert_eq(ids[0], "f")
  assert_eq(ids[1], "c")
  assert_eq(ids[2], "h")
}

///|
test "personal patrol policy recommendation lowers threshold only with a clear coverage gap" {
  let insufficient = @constraint.recommendPersonalPatrolPolicy({
    autoEnabled: true,
    currentMinPriority: "high",
    archiveApplied: 0,
    taskApplied: 0,
    archiveWaiting: 2,
    taskWaiting: 0,
    currentAutoArchive: true,
    currentAutoTask: true,
    currentArchiveMinPriority: "high",
    currentTaskMinPriority: "high",
    currentSourceThresholds: [],
    sourceStats: [],
  })
  assert_eq(insufficient.minPriority, "high")
  assert_eq(insufficient.reasonCode, "insufficient_data")
  assert_eq(insufficient.autoArchive, true)
  assert_eq(insufficient.autoTask, true)
  assert_eq(insufficient.archive.minPriority, "high")
  assert_eq(insufficient.archive.reasonCode, "insufficient_data")

  let gap = @constraint.recommendPersonalPatrolPolicy({
    autoEnabled: true,
    currentMinPriority: "high",
    archiveApplied: 1,
    taskApplied: 0,
    archiveWaiting: 6,
    taskWaiting: 1,
    currentAutoArchive: true,
    currentAutoTask: true,
    currentArchiveMinPriority: "high",
    currentTaskMinPriority: "high",
    currentSourceThresholds: [],
    sourceStats: [],
  })
  assert_eq(gap.minPriority, "medium")
  assert_eq(gap.reasonCode, "coverage_gap")
  assert_eq(gap.confidence, 35)
  assert_eq(gap.autoArchive, true)
  assert_eq(gap.autoTask, true)
  assert_eq(gap.archive.minPriority, "medium")
  assert_eq(gap.archive.reasonCode, "coverage_gap")
  assert_eq(gap.archive.confidence, 30)
  assert_eq(gap.task.minPriority, "high")
  assert_eq(gap.task.reasonCode, "insufficient_data")

  let balanced = @constraint.recommendPersonalPatrolPolicy({
    autoEnabled: true,
    currentMinPriority: "high",
    archiveApplied: 5,
    taskApplied: 2,
    archiveWaiting: 1,
    taskWaiting: 0,
    currentAutoArchive: true,
    currentAutoTask: true,
    currentArchiveMinPriority: "high",
    currentTaskMinPriority: "high",
    currentSourceThresholds: [],
    sourceStats: [],
  })
  assert_eq(balanced.minPriority, "high")
  assert_eq(balanced.reasonCode, "balanced")
  assert_eq(balanced.autoArchive, true)
  assert_eq(balanced.autoTask, true)
  assert_eq(balanced.archive.reasonCode, "balanced")
  assert_eq(balanced.archive.confidence, 60)
  assert_eq(balanced.task.reasonCode, "insufficient_data")

  let disabled = @constraint.recommendPersonalPatrolPolicy({
    autoEnabled: false,
    currentMinPriority: "medium",
    archiveApplied: 10,
    taskApplied: 0,
    archiveWaiting: 10,
    taskWaiting: 0,
    currentAutoArchive: false,
    currentAutoTask: false,
    currentArchiveMinPriority: "medium",
    currentTaskMinPriority: "medium",
    currentSourceThresholds: [],
    sourceStats: [],
  })
  assert_eq(disabled.minPriority, "medium")
  assert_eq(disabled.reasonCode, "policy_disabled")
  assert_eq(disabled.autoArchive, false)
  assert_eq(disabled.autoTask, false)
  assert_eq(disabled.archive.reasonCode, "policy_disabled")
}

///|
test "personal patrol policy recommends fine-grained action and source thresholds" {
  let result = @constraint.recommendPersonalPatrolPolicy({
    autoEnabled: true,
    currentMinPriority: "high",
    archiveApplied: 4,
    taskApplied: 2,
    archiveWaiting: 1,
    taskWaiting: 0,
    currentAutoArchive: true,
    currentAutoTask: true,
    currentArchiveMinPriority: "high",
    currentTaskMinPriority: "high",
    currentSourceThresholds: [
      { source: "calendar", minPriority: "urgent" },
    ],
    sourceStats: [
      { source: "email", applied: 1, waiting: 6 },
      { source: "matrix", applied: 4, waiting: 0 },
      { source: "calendar", applied: 2, waiting: 0 },
      { source: "webhook", applied: 0, waiting: 2 },
    ],
  })
  assert_eq(result.minPriority, "high")
  assert_eq(result.reasonCode, "balanced")
  assert_eq(result.sources.length(), 4)
  assert_eq(result.sources[0].source, "email")
  assert_eq(result.sources[0].minPriority, "medium")
  assert_eq(result.sources[0].currentMinPriority, "high")
  assert_eq(result.sources[0].reasonCode, "coverage_gap")
  assert_eq(result.sources[0].confidence, 30)
  assert_eq(result.sources[2].source, "calendar")
  assert_eq(result.sources[2].currentMinPriority, "urgent")
  assert_eq(result.sources[2].minPriority, "urgent")
  assert_eq(result.sources[3].reasonCode, "insufficient_data")
  assert_eq(result.sourceMinPriority.length(), 2)
  assert_eq(result.sourceMinPriority[0].source, "email")
  assert_eq(result.sourceMinPriority[0].minPriority, "medium")
  assert_eq(result.sourceMinPriority[1].source, "calendar")
  assert_eq(result.sourceMinPriority[1].minPriority, "urgent")
}

///|
test "personal patrol policy version evaluation detects adoption regression and rollback target" {
  let regressed = @constraint.evaluatePersonalPatrolPolicyVersions({
    currentVersion: 3,
    stats: [
      { version: 3, runs: 2, autoApplied: 2, manualApplied: 0, waiting: 8, failed: 1 },
      { version: 2, runs: 3, autoApplied: 7, manualApplied: 0, waiting: 3, failed: 0 },
      { version: 1, runs: 2, autoApplied: 2, manualApplied: 0, waiting: 1, failed: 0 },
    ],
  })
  assert_eq(regressed.status, "regressed")
  assert_eq(regressed.reasonCode, "quality_and_adoption_regression")
  assert_eq(regressed.currentVersion, 3)
  assert_eq(regressed.baselineVersion, 2)
  assert_eq(regressed.currentAdoptionRate, 20)
  assert_eq(regressed.baselineAdoptionRate, 70)
  assert_eq(regressed.delta, -50)
  assert_eq(regressed.rollbackVersion, 2)
  assert_eq(regressed.confidence, 95)

  let improving = @constraint.evaluatePersonalPatrolPolicyVersions({
    currentVersion: 4,
    stats: [
      { version: 4, runs: 2, autoApplied: 8, manualApplied: 0, waiting: 2, failed: 0 },
      { version: 3, runs: 3, autoApplied: 6, manualApplied: 0, waiting: 4, failed: 0 },
    ],
  })
  assert_eq(improving.status, "improving")
  assert_eq(improving.reasonCode, "adoption_gain")
  assert_eq(improving.delta, 20)
  assert_eq(improving.rollbackVersion, 0)
  assert_eq(improving.baselineVersion, 3)
}

///|
test "personal patrol policy version evaluation penalizes manual corrections and failures" {
  let qualityRegressed = @constraint.evaluatePersonalPatrolPolicyVersions({
    currentVersion: 3,
    stats: [
      { version: 3, runs: 2, autoApplied: 4, manualApplied: 3, waiting: 0, failed: 0 },
      { version: 2, runs: 3, autoApplied: 4, manualApplied: 0, waiting: 0, failed: 0 },
    ],
  })
  assert_eq(qualityRegressed.status, "regressed")
  assert_eq(qualityRegressed.reasonCode, "manual_correction_or_failure_spike")
  assert_eq(qualityRegressed.currentAdoptionRate, 100)
  assert_eq(qualityRegressed.baselineAdoptionRate, 100)
  assert_eq(qualityRegressed.currentQualityScore, 25)
  assert_eq(qualityRegressed.baselineQualityScore, 100)
  assert_eq(qualityRegressed.qualityDelta, -75)
  assert_eq(qualityRegressed.rollbackVersion, 2)

  let failureRegressed = @constraint.evaluatePersonalPatrolPolicyVersions({
    currentVersion: 4,
    stats: [
      { version: 4, runs: 2, autoApplied: 4, manualApplied: 0, waiting: 0, failed: 2 },
      { version: 3, runs: 3, autoApplied: 4, manualApplied: 0, waiting: 0, failed: 0 },
    ],
  })
  assert_eq(failureRegressed.status, "regressed")
  assert_eq(failureRegressed.reasonCode, "manual_correction_or_failure_spike")
  assert_eq(failureRegressed.currentQualityScore, 0)
  assert_eq(failureRegressed.baselineQualityScore, 100)
  assert_eq(failureRegressed.rollbackVersion, 3)
}

///|
test "personal patrol policy version evaluation requires comparable samples" {
  let thin = @constraint.evaluatePersonalPatrolPolicyVersions({
    currentVersion: 2,
    stats: [
      { version: 2, runs: 1, autoApplied: 1, manualApplied: 0, waiting: 1, failed: 0 },
      { version: 1, runs: 3, autoApplied: 5, manualApplied: 0, waiting: 1, failed: 0 },
    ],
  })
  assert_eq(thin.status, "insufficient_data")
  assert_eq(thin.reasonCode, "thin_current_samples")
  assert_eq(thin.rollbackVersion, 0)
  assert_eq(thin.confidence, 20)

  let noBaseline = @constraint.evaluatePersonalPatrolPolicyVersions({
    currentVersion: 3,
    stats: [
      { version: 3, runs: 2, autoApplied: 5, manualApplied: 0, waiting: 1, failed: 0 },
      { version: 2, runs: 1, autoApplied: 1, manualApplied: 0, waiting: 1, failed: 0 },
    ],
  })
  assert_eq(noBaseline.status, "insufficient_data")
  assert_eq(noBaseline.reasonCode, "no_baseline_version")
  assert_eq(noBaseline.currentAdoptionRate, 83)

  let stable = @constraint.evaluatePersonalPatrolPolicyVersions({
    currentVersion: 2,
    stats: [
      { version: 2, runs: 3, autoApplied: 6, manualApplied: 0, waiting: 2, failed: 0 },
      { version: 1, runs: 3, autoApplied: 5, manualApplied: 0, waiting: 2, failed: 0 },
    ],
  })
  assert_eq(stable.status, "stable")
  assert_eq(stable.reasonCode, "performance_stable")
}

///|
test "personal patrol experiment adopts a quality gain" {
  let result = @constraint.evaluatePersonalPatrolExperiment({
    experimentId: "exp-1",
    elapsedDays: 0,
    maxDurationDays: 21,
    stats: [
      { arm: "control", runs: 4, autoApplied: 6, manualApplied: 0, waiting: 4, failed: 0 },
      { arm: "candidate", runs: 4, autoApplied: 9, manualApplied: 0, waiting: 1, failed: 0 },
    ],
  })
  assert_eq(result.experimentId, "exp-1")
  assert_eq(result.status, "improving")
  assert_eq(result.decision, "adopt")
  assert_eq(result.reasonCode, "quality_gain")
  assert_eq(result.confidence, 95)
  assert_eq(result.controlAdoptionRate, 60)
  assert_eq(result.candidateAdoptionRate, 90)
  assert_eq(result.controlQualityScore, 60)
  assert_eq(result.candidateQualityScore, 90)
  assert_eq(result.adoptionDelta, 30)
  assert_eq(result.qualityDelta, 30)
}

///|
test "personal patrol experiment discards quality and adoption regressions" {
  let qualityRegression = @constraint.evaluatePersonalPatrolExperiment({
    experimentId: "exp-2",
    elapsedDays: 0,
    maxDurationDays: 21,
    stats: [
      { arm: "control", runs: 4, autoApplied: 5, manualApplied: 0, waiting: 5, failed: 0 },
      { arm: "candidate", runs: 4, autoApplied: 8, manualApplied: 5, waiting: 2, failed: 0 },
    ],
  })
  assert_eq(qualityRegression.status, "regressed")
  assert_eq(qualityRegression.decision, "discard")
  assert_eq(qualityRegression.reasonCode, "quality_regression")
  assert_eq(qualityRegression.adoptionDelta, 30)
  assert_eq(qualityRegression.qualityDelta, -20)

  let bothRegression = @constraint.evaluatePersonalPatrolExperiment({
    experimentId: "exp-3",
    elapsedDays: 0,
    maxDurationDays: 21,
    stats: [
      { arm: "control", runs: 4, autoApplied: 7, manualApplied: 0, waiting: 3, failed: 0 },
      { arm: "candidate", runs: 4, autoApplied: 1, manualApplied: 0, waiting: 9, failed: 0 },
    ],
  })
  assert_eq(bothRegression.status, "regressed")
  assert_eq(bothRegression.decision, "discard")
  assert_eq(bothRegression.reasonCode, "quality_and_adoption_regression")
  assert_eq(bothRegression.adoptionDelta, -60)
  assert_eq(bothRegression.qualityDelta, -60)
}

///|
test "personal patrol experiment keeps running until both arms have samples" {
  let thin = @constraint.evaluatePersonalPatrolExperiment({
    experimentId: "exp-4",
    elapsedDays: 0,
    maxDurationDays: 21,
    stats: [
      { arm: "control", runs: 2, autoApplied: 2, manualApplied: 0, waiting: 1, failed: 0 },
      { arm: "candidate", runs: 4, autoApplied: 8, manualApplied: 0, waiting: 0, failed: 0 },
    ],
  })
  assert_eq(thin.status, "insufficient_data")
  assert_eq(thin.decision, "keep_running")
  assert_eq(thin.reasonCode, "thin_control_samples")
  assert_eq(thin.confidence, 30)

  let stable = @constraint.evaluatePersonalPatrolExperiment({
    experimentId: "exp-5",
    elapsedDays: 0,
    maxDurationDays: 21,
    stats: [
      { arm: "control", runs: 4, autoApplied: 5, manualApplied: 0, waiting: 5, failed: 0 },
      { arm: "candidate", runs: 4, autoApplied: 5, manualApplied: 0, waiting: 5, failed: 0 },
    ],
  })
  assert_eq(stable.status, "stable")
  assert_eq(stable.decision, "keep_running")
  assert_eq(stable.reasonCode, "no_significant_difference")
}

///|
test "personal patrol experiment expires without a decision" {
  let thin = @constraint.evaluatePersonalPatrolExperiment({
    experimentId: "exp-6",
    elapsedDays: 21,
    maxDurationDays: 21,
    stats: [
      { arm: "control", runs: 2, autoApplied: 1, manualApplied: 0, waiting: 1, failed: 0 },
      { arm: "candidate", runs: 2, autoApplied: 1, manualApplied: 0, waiting: 1, failed: 0 },
    ],
  })
  assert_eq(thin.status, "insufficient_data")
  assert_eq(thin.decision, "discard")
  assert_eq(thin.reasonCode, "max_duration_reached")
  assert_eq(thin.elapsedDays, 21)
  assert_eq(thin.maxDurationDays, 21)
  assert_eq(thin.remainingDays, 0)
  assert_true(thin.expired)

  let stable = @constraint.evaluatePersonalPatrolExperiment({
    experimentId: "exp-7",
    elapsedDays: 30,
    maxDurationDays: 21,
    stats: [
      { arm: "control", runs: 4, autoApplied: 5, manualApplied: 0, waiting: 5, failed: 0 },
      { arm: "candidate", runs: 4, autoApplied: 5, manualApplied: 0, waiting: 5, failed: 0 },
    ],
  })
  assert_eq(stable.status, "stable")
  assert_eq(stable.decision, "discard")
  assert_eq(stable.reasonCode, "max_duration_reached")
  assert_eq(stable.remainingDays, 0)
  assert_true(stable.expired)

  let adopt = @constraint.evaluatePersonalPatrolExperiment({
    experimentId: "exp-8",
    elapsedDays: 25,
    maxDurationDays: 21,
    stats: [
      { arm: "control", runs: 4, autoApplied: 6, manualApplied: 0, waiting: 4, failed: 0 },
      { arm: "candidate", runs: 4, autoApplied: 9, manualApplied: 0, waiting: 1, failed: 0 },
    ],
  })
  assert_eq(adopt.status, "improving")
  assert_eq(adopt.decision, "adopt")
  assert_eq(adopt.reasonCode, "quality_gain")
  assert_true(adopt.expired)

  let notExpired = @constraint.evaluatePersonalPatrolExperiment({
    experimentId: "exp-9",
    elapsedDays: 20,
    maxDurationDays: 21,
    stats: [
      { arm: "control", runs: 4, autoApplied: 5, manualApplied: 0, waiting: 5, failed: 0 },
      { arm: "candidate", runs: 4, autoApplied: 5, manualApplied: 0, waiting: 5, failed: 0 },
    ],
  })
  assert_eq(notExpired.decision, "keep_running")
  assert_eq(notExpired.reasonCode, "no_significant_difference")
  assert_eq(notExpired.remainingDays, 1)
  assert_false(notExpired.expired)
}

///|
test "personal patrol selection converges early on a strong candidate" {
  let result = @constraint.selectPersonalPatrolExperimentCandidate({
    experimentId: "series-1",
    elapsedDays: 2,
    maxDurationDays: 21,
    minRunsPerCandidate: 4,
    currentCandidateId: "",
    control: {
      arm: "control",
      runs: 4,
      autoApplied: 5,
      manualApplied: 0,
      waiting: 5,
      failed: 0,
    },
    candidates: [
      {
        candidateId: "candidate-1",
        runs: 2,
        autoApplied: 9,
        manualApplied: 0,
        waiting: 1,
        failed: 0,
      },
      {
        candidateId: "candidate-2",
        runs: 0,
        autoApplied: 0,
        manualApplied: 0,
        waiting: 0,
        failed: 0,
      },
    ],
  })
  assert_eq(result.action, "promote")
  assert_eq(result.status, "improving")
  assert_eq(result.reasonCode, "early_convergence")
  assert_true(result.earlyConverged)
  assert_eq(result.selectedCandidateId, "candidate-1")
  assert_eq(result.recommendedCandidateId, "candidate-1")
  assert_eq(result.exploredCandidates, 0)
  assert_eq(result.totalCandidates, 2)
  assert_eq(result.recommendedQualityDelta, 40)
  assert_eq(result.recommendedAdoptionDelta, 40)
  assert_eq(result.confidence, 95)
}

///|
test "personal patrol selection rotates unexplored candidates before comparing" {
  let result = @constraint.selectPersonalPatrolExperimentCandidate({
    experimentId: "series-2",
    elapsedDays: 3,
    maxDurationDays: 21,
    minRunsPerCandidate: 4,
    currentCandidateId: "",
    control: {
      arm: "control",
      runs: 4,
      autoApplied: 6,
      manualApplied: 0,
      waiting: 4,
      failed: 0,
    },
    candidates: [
      {
        candidateId: "candidate-1",
        runs: 2,
        autoApplied: 6,
        manualApplied: 0,
        waiting: 4,
        failed: 0,
      },
      {
        candidateId: "candidate-2",
        runs: 0,
        autoApplied: 0,
        manualApplied: 0,
        waiting: 0,
        failed: 0,
      },
    ],
  })
  assert_eq(result.action, "continue")
  assert_eq(result.status, "insufficient_data")
  assert_eq(result.reasonCode, "candidate_exploration")
  assert_eq(result.selectedCandidateId, "candidate-2")
  assert_eq(result.exploredCandidates, 0)
  assert_false(result.earlyConverged)
  assert_eq(result.confidence, 0)
}

///|
test "personal patrol selection abandons a strongly regressed current candidate" {
  let result = @constraint.selectPersonalPatrolExperimentCandidate({
    experimentId: "series-3",
    elapsedDays: 4,
    maxDurationDays: 21,
    minRunsPerCandidate: 4,
    currentCandidateId: "candidate-1",
    control: {
      arm: "control",
      runs: 4,
      autoApplied: 6,
      manualApplied: 0,
      waiting: 4,
      failed: 0,
    },
    candidates: [
      {
        candidateId: "candidate-1",
        runs: 2,
        autoApplied: 3,
        manualApplied: 0,
        waiting: 7,
        failed: 0,
      },
      {
        candidateId: "candidate-2",
        runs: 1,
        autoApplied: 6,
        manualApplied: 0,
        waiting: 4,
        failed: 0,
      },
    ],
  })
  assert_eq(result.action, "switch")
  assert_eq(result.reasonCode, "current_candidate_regressed_switch")
  assert_eq(result.selectedCandidateId, "candidate-2")
  assert_eq(result.status, "stable")
  assert_eq(result.confidence, 95)
}

///|
test "personal patrol selection promotes the best explored candidate" {
  let result = @constraint.selectPersonalPatrolExperimentCandidate({
    experimentId: "series-4",
    elapsedDays: 8,
    maxDurationDays: 21,
    minRunsPerCandidate: 4,
    currentCandidateId: "candidate-1",
    control: {
      arm: "control",
      runs: 4,
      autoApplied: 6,
      manualApplied: 0,
      waiting: 4,
      failed: 0,
    },
    candidates: [
      {
        candidateId: "candidate-1",
        runs: 4,
        autoApplied: 7,
        manualApplied: 0,
        waiting: 3,
        failed: 0,
      },
      {
        candidateId: "candidate-2",
        runs: 4,
        autoApplied: 9,
        manualApplied: 0,
        waiting: 1,
        failed: 0,
      },
    ],
  })
  assert_eq(result.action, "promote")
  assert_eq(result.status, "improving")
  assert_eq(result.reasonCode, "quality_gain")
  assert_false(result.earlyConverged)
  assert_eq(result.selectedCandidateId, "candidate-2")
  assert_eq(result.recommendedCandidateId, "candidate-2")
  assert_eq(result.exploredCandidates, 2)
  assert_eq(result.recommendedQualityDelta, 30)
}

///|
test "personal patrol selection uses contextual bandit after full exploration" {
  let result = @constraint.selectPersonalPatrolExperimentCandidate({
    experimentId: "series-5",
    elapsedDays: 8,
    maxDurationDays: 21,
    minRunsPerCandidate: 4,
    currentCandidateId: "candidate-2",
    control: {
      arm: "control",
      runs: 4,
      autoApplied: 60,
      manualApplied: 0,
      waiting: 40,
      failed: 0,
    },
    candidates: [
      {
        candidateId: "candidate-1",
        runs: 4,
        autoApplied: 65,
        manualApplied: 0,
        waiting: 35,
        failed: 0,
      },
      {
        candidateId: "candidate-2",
        runs: 8,
        autoApplied: 64,
        manualApplied: 0,
        waiting: 36,
        failed: 0,
      },
    ],
  })
  assert_eq(result.action, "switch")
  assert_eq(result.status, "stable")
  assert_eq(result.reasonCode, "bandit_switch")
  assert_eq(result.selectedCandidateId, "candidate-1")
  assert_eq(result.exploredCandidates, 2)
  assert_eq(result.confidence, 95)
}

///|
test "personal patrol selection stops when all explored candidates regress" {
  let result = @constraint.selectPersonalPatrolExperimentCandidate({
    experimentId: "series-6",
    elapsedDays: 8,
    maxDurationDays: 21,
    minRunsPerCandidate: 4,
    currentCandidateId: "candidate-1",
    control: {
      arm: "control",
      runs: 4,
      autoApplied: 6,
      manualApplied: 0,
      waiting: 4,
      failed: 0,
    },
    candidates: [
      {
        candidateId: "candidate-1",
        runs: 4,
        autoApplied: 3,
        manualApplied: 0,
        waiting: 7,
        failed: 0,
      },
      {
        candidateId: "candidate-2",
        runs: 4,
        autoApplied: 2,
        manualApplied: 0,
        waiting: 8,
        failed: 0,
      },
    ],
  })
  assert_eq(result.action, "stop")
  assert_eq(result.status, "regressed")
  assert_eq(result.reasonCode, "all_candidates_regressed")
  assert_eq(result.selectedCandidateId, "")
  assert_eq(result.recommendedCandidateId, "")
  assert_eq(result.confidence, 95)
}

///|
test "personal patrol selection handles thin control and expiry safely" {
  let thin = @constraint.selectPersonalPatrolExperimentCandidate({
    experimentId: "series-7",
    elapsedDays: 1,
    maxDurationDays: 21,
    minRunsPerCandidate: 4,
    currentCandidateId: "",
    control: {
      arm: "control",
      runs: 1,
      autoApplied: 1,
      manualApplied: 0,
      waiting: 1,
      failed: 0,
    },
    candidates: [
      {
        candidateId: "candidate-1",
        runs: 0,
        autoApplied: 0,
        manualApplied: 0,
        waiting: 0,
        failed: 0,
      },
    ],
  })
  assert_eq(thin.action, "continue")
  assert_eq(thin.status, "insufficient_data")
  assert_eq(thin.reasonCode, "thin_control_samples")
  assert_eq(thin.selectedCandidateId, "candidate-1")
  assert_eq(thin.confidence, 0)

  let expired = @constraint.selectPersonalPatrolExperimentCandidate({
    experimentId: "series-8",
    elapsedDays: 21,
    maxDurationDays: 21,
    minRunsPerCandidate: 4,
    currentCandidateId: "candidate-1",
    control: {
      arm: "control",
      runs: 4,
      autoApplied: 6,
      manualApplied: 0,
      waiting: 4,
      failed: 0,
    },
    candidates: [
      {
        candidateId: "candidate-1",
        runs: 4,
        autoApplied: 6,
        manualApplied: 0,
        waiting: 4,
        failed: 0,
      },
      {
        candidateId: "candidate-2",
        runs: 4,
        autoApplied: 6,
        manualApplied: 0,
        waiting: 4,
        failed: 0,
      },
    ],
  })
  assert_eq(expired.action, "stop")
  assert_eq(expired.status, "stable")
  assert_eq(expired.reasonCode, "max_duration_reached")
  assert_true(expired.expired)

  let strong = @constraint.selectPersonalPatrolExperimentCandidate({
    experimentId: "series-9",
    elapsedDays: 30,
    maxDurationDays: 21,
    minRunsPerCandidate: 4,
    currentCandidateId: "candidate-1",
    control: {
      arm: "control",
      runs: 4,
      autoApplied: 6,
      manualApplied: 0,
      waiting: 4,
      failed: 0,
    },
    candidates: [
      {
        candidateId: "candidate-1",
        runs: 4,
        autoApplied: 9,
        manualApplied: 0,
        waiting: 1,
        failed: 0,
      },
    ],
  })
  assert_eq(strong.action, "promote")
  assert_eq(strong.reasonCode, "quality_gain")
  assert_true(strong.expired)
}

///|
test "personal patrol selection reports missing candidates" {
  let result = @constraint.selectPersonalPatrolExperimentCandidate({
    experimentId: "series-empty",
    elapsedDays: 0,
    maxDurationDays: 21,
    minRunsPerCandidate: 4,
    currentCandidateId: "",
    control: {
      arm: "control",
      runs: 0,
      autoApplied: 0,
      manualApplied: 0,
      waiting: 0,
      failed: 0,
    },
    candidates: [],
  })
  assert_eq(result.action, "stop")
  assert_eq(result.status, "insufficient_data")
  assert_eq(result.reasonCode, "missing_candidates")
  assert_eq(result.totalCandidates, 0)
  assert_eq(result.confidence, 0)
}

///|
test "personal preference evidence scores support, confidence, and clarification" {
  let scores = @constraint.scorePersonalPreferenceEvidence({
    items: [
      { id: "density:concise", supports: 4, contradicts: 1, explicit: false },
      { id: "focus:50", supports: 5, contradicts: 0, explicit: true },
      { id: "density:standard", supports: 2, contradicts: 2, explicit: false },
      { id: "patrol:autonomy", supports: 1, contradicts: 0, explicit: false },
      { id: "", supports: 4, contradicts: 0, explicit: false },
    ],
  })
  assert_eq(scores.length(), 4)
  assert_eq(scores[0].id, "density:concise")
  assert_eq(scores[0].total, 5)
  assert_eq(scores[0].supportRate, 80)
  assert_eq(scores[0].confidence, 69)
  assert_eq(scores[0].status, "positive")
  assert_false(scores[0].needsClarification)
  assert_eq(scores[1].confidence, 93)
  assert_eq(scores[1].status, "positive")
  assert_eq(scores[2].supportRate, 50)
  assert_eq(scores[2].confidence, 40)
  assert_eq(scores[2].status, "mixed")
  assert_true(scores[2].needsClarification)
  assert_eq(scores[3].status, "insufficient")
  assert_eq(scores[3].confidence, 37)
  assert_false(scores[3].needsClarification)
}

///|
test "personal preference replay marks positive paired uplift as promising" {
  let result = @constraint.evaluatePersonalPreferenceReplay({
    policyKind: "density",
    policyScores: [100, 0, 100, 0, 100, 0, 100, 100, 0, 100],
    baselineScores: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    matchedDays: 6,
    mismatchDays: 4,
  })
  assert_eq(result.policyKind, "density")
  assert_eq(result.judgedDays, 10)
  assert_eq(result.policyEstimatedRate, 60)
  assert_eq(result.baselineActualRate, 0)
  assert_eq(result.uplift, 60)
  assert_eq(result.lowerBound, 28)
  assert_eq(result.upperBound, 92)
  assert_eq(result.verdict, "promising")
  assert_eq(result.reasonCode, "positive_uplift")
  assert_eq(result.recommendation, "suggest")
  assert_eq(result.confidence, 85)
}

///|
test "personal preference replay holds when paired uplift is clearly negative" {
  let result = @constraint.evaluatePersonalPreferenceReplay({
    policyKind: "focus",
    policyScores: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    baselineScores: [100, 100, 100, 100, 100, 100, 0, 0, 0, 0],
    matchedDays: 4,
    mismatchDays: 6,
  })
  assert_eq(result.uplift, -60)
  assert_eq(result.lowerBound, -92)
  assert_eq(result.upperBound, -28)
  assert_eq(result.verdict, "not_beneficial")
  assert_eq(result.reasonCode, "negative_uplift")
  assert_eq(result.recommendation, "hold")
  assert_eq(result.confidence, 85)
}

///|
test "personal preference replay asks for clarification when interval straddles zero" {
  let result = @constraint.evaluatePersonalPreferenceReplay({
    policyKind: "density",
    policyScores: [100, 100, 100, 0, 0, 0, 0, 0, 0, 0],
    baselineScores: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    matchedDays: 5,
    mismatchDays: 5,
  })
  assert_eq(result.uplift, 30)
  assert_eq(result.lowerBound, 0)
  assert_eq(result.upperBound, 60)
  assert_eq(result.verdict, "inconclusive")
  assert_eq(result.reasonCode, "uncertain_uplift")
  assert_eq(result.recommendation, "clarify")
  assert_eq(result.confidence, 60)
}

///|
test "personal patrol bandit history calibrates confidence and exploration" {
  let calibration = @constraint.calibratePersonalPatrolBanditHistory([
    {
      candidateId: "candidate-1",
      family: "full",
      fingerprint: "fp-1",
      status: "adopted",
      adoptedVersion: 5,
      rejected: false,
      sample: 8,
      qualityScore: 90,
    },
    {
      candidateId: "candidate-2",
      family: "threshold_only",
      fingerprint: "fp-2",
      status: "discarded",
      adoptedVersion: 0,
      rejected: true,
      sample: 0,
      qualityScore: 0,
    },
  ])
  assert_eq(calibration.knownFingerprints, 2)
  assert_eq(calibration.adopted, 1)
  assert_eq(calibration.rejected, 1)
  assert_eq(calibration.evidence, 1)
  assert_eq(calibration.priorQuality, 90)
  assert_eq(calibration.status, "neutral")
  assert_eq(calibration.reasonCode, "balanced_history")

  let selection = @constraint.selectPersonalPatrolExperimentCandidateWithHistory(
    {
      experimentId: "series-history",
      elapsedDays: 2,
      maxDurationDays: 21,
      minRunsPerCandidate: 4,
      currentCandidateId: "candidate-1",
      control: {
        arm: "control",
        runs: 4,
        autoApplied: 5,
        manualApplied: 0,
        waiting: 5,
        failed: 0,
      },
      candidates: [
        {
          candidateId: "candidate-1",
          runs: 2,
          autoApplied: 7,
          manualApplied: 0,
          waiting: 3,
          failed: 0,
        },
        {
          candidateId: "candidate-2",
          runs: 0,
          autoApplied: 0,
          manualApplied: 0,
          waiting: 0,
          failed: 0,
        },
      ],
    },
    [
      {
        candidateId: "candidate-1",
        family: "full",
        fingerprint: "fp-1",
        status: "adopted",
        adoptedVersion: 5,
        rejected: false,
        sample: 8,
        qualityScore: 90,
      },
      {
        candidateId: "candidate-2",
        family: "threshold_only",
        fingerprint: "fp-2",
        status: "discarded",
        adoptedVersion: 0,
        rejected: true,
        sample: 0,
        qualityScore: 0,
      },
    ],
  )
  assert_eq(selection.calibrationKnownFingerprints, 2)
  assert_eq(selection.calibrationPriorQuality, 90)
  assert_eq(selection.calibrationReasonCode, "balanced_history")
  assert_eq(selection.evaluations[0].qualityDelta, 23)
  assert_eq(selection.evaluations[0].banditScore, 2857)
  assert_eq(selection.evaluations[0].historySource, "candidate")
  assert_eq(selection.evaluations[0].historyStatus, "adopted")
  assert_eq(selection.evaluations[1].historySource, "candidate")
  assert_eq(selection.evaluations[1].historyStatus, "discarded")
}

///|
test "personal exploration budget derives from replay signals" {
  let negative = @constraint.derivePersonalExplorationBudget({
    preferenceHold: 1,
    preferencePromising: 0,
    preferenceClarify: 0,
    goalSuppressed: 0,
    goalPromising: 0,
    goalConfirm: 0,
  })
  assert_eq(negative.percent, 75)
  assert_eq(negative.status, "cautious")
  assert_eq(negative.reasonCode, "replay_negative")
  assert_eq(negative.negativeSignals, 1)

  let strongNegative = @constraint.derivePersonalExplorationBudget({
    preferenceHold: 1,
    preferencePromising: 1,
    preferenceClarify: 0,
    goalSuppressed: 1,
    goalPromising: 0,
    goalConfirm: 0,
  })
  assert_eq(strongNegative.percent, 60)
  assert_eq(strongNegative.status, "cautious")
  assert_eq(strongNegative.reasonCode, "replay_negative_strong")
  assert_eq(strongNegative.positiveSignals, 1)

  let mixed = @constraint.derivePersonalExplorationBudget({
    preferenceHold: 1,
    preferencePromising: 1,
    preferenceClarify: 0,
    goalSuppressed: 0,
    goalPromising: 0,
    goalConfirm: 0,
  })
  assert_eq(mixed.percent, 95)
  assert_eq(mixed.status, "neutral")
  assert_eq(mixed.reasonCode, "replay_mixed")

  let positive = @constraint.derivePersonalExplorationBudget({
    preferenceHold: 0,
    preferencePromising: 1,
    preferenceClarify: 0,
    goalSuppressed: 0,
    goalPromising: 1,
    goalConfirm: 0,
  })
  assert_eq(positive.percent, 130)
  assert_eq(positive.status, "exploratory")
  assert_eq(positive.reasonCode, "replay_positive_strong")

  let singlePositive = @constraint.derivePersonalExplorationBudget({
    preferenceHold: 0,
    preferencePromising: 0,
    preferenceClarify: 0,
    goalSuppressed: 0,
    goalPromising: 1,
    goalConfirm: 0,
  })
  assert_eq(singlePositive.percent, 115)
  assert_eq(singlePositive.status, "exploratory")
  assert_eq(singlePositive.reasonCode, "replay_positive")

  let uncertain = @constraint.derivePersonalExplorationBudget({
    preferenceHold: 0,
    preferencePromising: 0,
    preferenceClarify: 1,
    goalSuppressed: 0,
    goalPromising: 0,
    goalConfirm: 2,
  })
  assert_eq(uncertain.percent, 100)
  assert_eq(uncertain.reasonCode, "replay_uncertain")
  assert_eq(uncertain.uncertainSignals, 3)

  let none = @constraint.derivePersonalExplorationBudget({
    preferenceHold: 0,
    preferencePromising: 0,
    preferenceClarify: 0,
    goalSuppressed: 0,
    goalPromising: 0,
    goalConfirm: 0,
  })
  assert_eq(none.percent, 100)
  assert_eq(none.reasonCode, "replay_insufficient")
}

///|
test "personal patrol selection scales exploration bonus by budget" {
  let input : @constraint.PersonalPatrolExperimentSelectionInput = {
    experimentId: "series-budget",
    elapsedDays: 2,
    maxDurationDays: 21,
    minRunsPerCandidate: 4,
    currentCandidateId: "candidate-1",
    control: {
      arm: "control",
      runs: 4,
      autoApplied: 5,
      manualApplied: 0,
      waiting: 5,
      failed: 0,
    },
    candidates: [
      {
        candidateId: "candidate-1",
        runs: 2,
        autoApplied: 7,
        manualApplied: 0,
        waiting: 3,
        failed: 0,
      },
      {
        candidateId: "candidate-2",
        runs: 0,
        autoApplied: 0,
        manualApplied: 0,
        waiting: 0,
        failed: 0,
      },
    ],
  }
  let history : Array[@constraint.PersonalPatrolCandidateHistory] = [
    {
      candidateId: "candidate-1",
      family: "full",
      fingerprint: "fp-1",
      status: "adopted",
      adoptedVersion: 5,
      rejected: false,
      sample: 8,
      qualityScore: 90,
    },
    {
      candidateId: "candidate-2",
      family: "threshold_only",
      fingerprint: "fp-2",
      status: "discarded",
      adoptedVersion: 0,
      rejected: true,
      sample: 0,
      qualityScore: 0,
    },
  ]
  let normal = @constraint.selectPersonalPatrolExperimentCandidateWithHistory(
    input,
    history,
  )
  let cautious = @constraint.selectPersonalPatrolExperimentCandidateWithBudget(
    input,
    history,
    50,
  )
  let exploratory = @constraint.selectPersonalPatrolExperimentCandidateWithBudget(
    input,
    history,
    150,
  )
  let clampedLow = @constraint.selectPersonalPatrolExperimentCandidateWithBudget(
    input,
    history,
    10,
  )
  let clampedHigh = @constraint.selectPersonalPatrolExperimentCandidateWithBudget(
    input,
    history,
    400,
  )
  assert_eq(normal.explorationBudgetPercent, 100)
  assert_eq(cautious.explorationBudgetPercent, 50)
  assert_eq(exploratory.explorationBudgetPercent, 150)
  assert_eq(clampedLow.explorationBudgetPercent, 50)
  assert_eq(clampedHigh.explorationBudgetPercent, 150)
  assert_eq(normal.evaluations[0].banditScore, 2857)
  assert_eq(cautious.evaluations[0].banditScore, 2828)
  assert_eq(exploratory.evaluations[0].banditScore, 2885)
  assert_eq(clampedLow.evaluations[0].banditScore, 2828)
  assert_eq(clampedHigh.evaluations[0].banditScore, 2885)
  assert_eq(
    cautious.evaluations[0].qualityDelta,
    normal.evaluations[0].qualityDelta,
  )
  assert_eq(
    cautious.evaluations[0].adoptionDelta,
    normal.evaluations[0].adoptionDelta,
  )
}

///|
fn familyPriorHistory() -> Array[@constraint.PersonalPatrolCandidateHistory] {
  [
    {
      candidateId: "old-1",
      family: "global_only",
      fingerprint: "fp-a",
      status: "adopted",
      adoptedVersion: 3,
      rejected: false,
      sample: 6,
      qualityScore: 80,
    },
    {
      candidateId: "old-2",
      family: "global_only",
      fingerprint: "fp-b",
      status: "adopted",
      adoptedVersion: 4,
      rejected: false,
      sample: 6,
      qualityScore: 80,
    },
    {
      candidateId: "old-3",
      family: "threshold_only",
      fingerprint: "fp-c",
      status: "discarded",
      adoptedVersion: 0,
      rejected: true,
      sample: 0,
      qualityScore: 0,
    },
  ]
}

///|
fn familyPriorInput(experimentId : String) -> @constraint.PersonalPatrolExperimentSelectionInput {
  {
    experimentId,
    elapsedDays: 3,
    maxDurationDays: 21,
    minRunsPerCandidate: 4,
    currentCandidateId: "candidate-1",
    control: {
      arm: "control",
      runs: 4,
      autoApplied: 5,
      manualApplied: 0,
      waiting: 5,
      failed: 0,
    },
    candidates: [
      {
        candidateId: "candidate-1",
        runs: 3,
        autoApplied: 6,
        manualApplied: 0,
        waiting: 2,
        failed: 0,
      },
      {
        candidateId: "candidate-2",
        runs: 3,
        autoApplied: 7,
        manualApplied: 0,
        waiting: 3,
        failed: 0,
      },
    ],
  }
}

///|
test "personal patrol candidate family aggregation summarizes prior outcomes" {
  let history = familyPriorHistory()
  let adopted = @constraint.aggregatePatrolFamilyHistory(history, "global_only")
  assert_eq(adopted.family, "global_only")
  assert_eq(adopted.status, "adopted")
  assert_eq(adopted.rejected, false)
  assert_eq(adopted.sample, 12)
  assert_eq(adopted.qualityScore, 80)

  let discarded = @constraint.aggregatePatrolFamilyHistory(history, "threshold_only")
  assert_eq(discarded.status, "discarded")
  assert_eq(discarded.rejected, true)
  assert_eq(discarded.sample, 0)
  assert_eq(discarded.qualityScore, 0)

  let missing = @constraint.aggregatePatrolFamilyHistory(history, "unknown_family")
  assert_eq(missing.status, "")
  assert_eq(@constraint.aggregatePatrolFamilyHistory(history, "").status, "")

  let resolved = @constraint.patrolCandidateHistoryWithPrior(
    history,
    [
      {
        candidateId: "candidate-1",
        family: "threshold_only",
        fingerprint: "fp-new-1",
      },
    ],
    "candidate-1",
  )
  assert_eq(resolved.1, "family")
  assert_eq(resolved.0.status, "discarded")
}

///|
test "personal patrol selection prefers fingerprint priors over candidate ids" {
  let history : Array[@constraint.PersonalPatrolCandidateHistory] = [
    {
      candidateId: "candidate-1",
      family: "full",
      fingerprint: "fp-legacy",
      status: "discarded",
      adoptedVersion: 0,
      rejected: true,
      sample: 9,
      qualityScore: 20,
    },
    {
      candidateId: "candidate-2",
      family: "full",
      fingerprint: "fp-adopted",
      status: "adopted",
      adoptedVersion: 5,
      rejected: false,
      sample: 8,
      qualityScore: 90,
    },
  ]
  let contexts : Array[@constraint.PersonalPatrolCandidateContext] = [
    { candidateId: "candidate-1", family: "full", fingerprint: "fp-adopted" },
    { candidateId: "candidate-2", family: "full", fingerprint: "fp-legacy" },
  ]
  let withPriors = @constraint.selectPersonalPatrolExperimentCandidateWithContexts(
    familyPriorInput("series-fingerprint"),
    history,
    100,
    contexts,
  )
  assert_eq(withPriors.evaluations[0].historySource, "fingerprint")
  assert_eq(withPriors.evaluations[0].historyStatus, "adopted")
  assert_eq(withPriors.evaluations[0].qualityDelta, 28)
  assert_eq(withPriors.evaluations[0].banditScore, 3486)
  assert_eq(withPriors.evaluations[1].historySource, "fingerprint")
  assert_eq(withPriors.evaluations[1].historyStatus, "discarded")
  assert_eq(withPriors.evaluations[1].banditScore, 1380)
  assert_eq(withPriors.action, "promote")
  assert_eq(withPriors.reasonCode, "early_convergence")
  assert_eq(withPriors.recommendedCandidateId, "candidate-1")

  let withoutPriors = @constraint.selectPersonalPatrolExperimentCandidateWithContexts(
    familyPriorInput("series-fingerprint"),
    [],
    100,
    [],
  )
  assert_eq(withoutPriors.evaluations[0].historySource, "none")
  assert_eq(withoutPriors.evaluations[0].historyStatus, "")
  assert_eq(withoutPriors.evaluations[0].qualityDelta, 25)
  assert_eq(withoutPriors.evaluations[0].banditScore, 3432)
  assert_eq(withoutPriors.evaluations[1].banditScore, 2766)
}

///|
test "personal patrol selection falls back to candidate family priors" {
  let contexts : Array[@constraint.PersonalPatrolCandidateContext] = [
    {
      candidateId: "candidate-1",
      family: "threshold_only",
      fingerprint: "fp-new-1",
    },
    {
      candidateId: "candidate-2",
      family: "global_only",
      fingerprint: "fp-new-2",
    },
  ]
  let selection = @constraint.selectPersonalPatrolExperimentCandidateWithContexts(
    familyPriorInput("series-family"),
    familyPriorHistory(),
    100,
    contexts,
  )
  assert_eq(selection.calibrationStatus, "positive")
  assert_eq(selection.evaluations[0].family, "threshold_only")
  assert_eq(selection.evaluations[0].historySource, "family")
  assert_eq(selection.evaluations[0].historyStatus, "discarded")
  assert_eq(selection.evaluations[0].banditScore, 3217)
  assert_eq(selection.evaluations[1].family, "global_only")
  assert_eq(selection.evaluations[1].historySource, "family")
  assert_eq(selection.evaluations[1].historyStatus, "adopted")
  assert_eq(selection.evaluations[1].qualityDelta, 24)
  assert_eq(selection.evaluations[1].banditScore, 2953)
  assert_eq(selection.action, "promote")
  assert_eq(selection.recommendedCandidateId, "candidate-1")
}

///|
test "personal patrol calibration tightens or relaxes early convergence" {
  let input : @constraint.PersonalPatrolExperimentSelectionInput = {
    experimentId: "series-calibration",
    elapsedDays: 3,
    maxDurationDays: 21,
    minRunsPerCandidate: 2,
    currentCandidateId: "candidate-1",
    control: {
      arm: "control",
      runs: 4,
      autoApplied: 5,
      manualApplied: 0,
      waiting: 5,
      failed: 0,
    },
    candidates: [
      {
        candidateId: "candidate-1",
        runs: 2,
        autoApplied: 7,
        manualApplied: 0,
        waiting: 3,
        failed: 0,
      },
      {
        candidateId: "candidate-2",
        runs: 0,
        autoApplied: 0,
        manualApplied: 0,
        waiting: 0,
        failed: 0,
      },
    ],
  }
  let contexts : Array[@constraint.PersonalPatrolCandidateContext] = [
    { candidateId: "candidate-1", family: "full", fingerprint: "fp-new" },
    { candidateId: "candidate-2", family: "full", fingerprint: "fp-new-2" },
  ]
  let positiveHistory : Array[@constraint.PersonalPatrolCandidateHistory] = [
    {
      candidateId: "old-1",
      family: "full",
      fingerprint: "fp-pos-1",
      status: "adopted",
      adoptedVersion: 4,
      rejected: false,
      sample: 4,
      qualityScore: 70,
    },
    {
      candidateId: "old-2",
      family: "full",
      fingerprint: "fp-pos-2",
      status: "adopted",
      adoptedVersion: 5,
      rejected: false,
      sample: 4,
      qualityScore: 70,
    },
  ]
  let relaxed = @constraint.selectPersonalPatrolExperimentCandidateWithContexts(
    input,
    positiveHistory,
    100,
    contexts,
  )
  assert_eq(relaxed.calibrationStatus, "positive")
  assert_eq(relaxed.evaluations[0].qualityDelta, 20)
  assert_eq(relaxed.action, "promote")
  assert_eq(relaxed.reasonCode, "early_convergence")
  assert_eq(relaxed.selectedCandidateId, "candidate-1")

  let negativeHistory : Array[@constraint.PersonalPatrolCandidateHistory] = [
    {
      candidateId: "old-1",
      family: "full",
      fingerprint: "fp-neg-1",
      status: "adopted",
      adoptedVersion: 4,
      rejected: false,
      sample: 5,
      qualityScore: 62,
    },
    {
      candidateId: "old-2",
      family: "full",
      fingerprint: "fp-neg-2",
      status: "discarded",
      adoptedVersion: 0,
      rejected: true,
      sample: 6,
      qualityScore: 0,
    },
    {
      candidateId: "old-3",
      family: "full",
      fingerprint: "fp-neg-3",
      status: "discarded",
      adoptedVersion: 0,
      rejected: true,
      sample: 4,
      qualityScore: 0,
    },
  ]
  let tightened = @constraint.selectPersonalPatrolExperimentCandidateWithContexts(
    input,
    negativeHistory,
    100,
    contexts,
  )
  assert_eq(tightened.calibrationStatus, "negative")
  assert_eq(tightened.evaluations[0].historyStatus, "discarded")
  assert_eq(tightened.evaluations[0].qualityDelta, 19)
  assert_eq(tightened.action, "continue")
  assert_eq(tightened.reasonCode, "candidate_exploration")
  assert_eq(tightened.selectedCandidateId, "candidate-2")
}

///|
test "personal preference replay requires enough samples and contrast days" {
  let sparse = @constraint.evaluatePersonalPreferenceReplay({
    policyKind: "density",
    policyScores: [100, 100, 0, 0, 100],
    baselineScores: [0, 0, 0, 0, 0],
    matchedDays: 3,
    mismatchDays: 2,
  })
  assert_eq(sparse.judgedDays, 5)
  assert_eq(sparse.verdict, "insufficient")
  assert_eq(sparse.reasonCode, "insufficient_samples")
  assert_eq(sparse.recommendation, "suggest")

  let noContrast = @constraint.evaluatePersonalPreferenceReplay({
    policyKind: "density",
    policyScores: [100, 0, 100, 100, 0, 100, 100, 100, 0, 100],
    baselineScores: [100, 0, 100, 100, 0, 100, 100, 100, 0, 100],
    matchedDays: 10,
    mismatchDays: 0,
  })
  assert_eq(noContrast.verdict, "insufficient")
  assert_eq(noContrast.reasonCode, "insufficient_contrast")
  assert_eq(noContrast.recommendation, "suggest")
}

///|
test "personal goal advance gate blocks on a confident negative replay" {
  let decision = @constraint.selectPersonalGoalAdvanceGate({
    goalId: "goal-1",
    replayVerdict: "not_beneficial",
    replayConfidence: 84,
    recentFailureStreak: 1,
    judgedAttempts: 10,
    failedAttempts: 7,
    successRate: 30,
  })
  assert_eq(decision.goalId, "goal-1")
  assert_eq(decision.gate, "block")
  assert_eq(decision.reasonCode, "replay_hold")
  assert_eq(decision.confidence, 84)
  assert_true(decision.suppressed)
}

///|
test "personal goal advance gate downgrades an uncertain negative replay to confirm" {
  let decision = @constraint.selectPersonalGoalAdvanceGate({
    goalId: "goal-2",
    replayVerdict: "not_beneficial",
    replayConfidence: 40,
    recentFailureStreak: 0,
    judgedAttempts: 8,
    failedAttempts: 5,
    successRate: 38,
  })
  assert_eq(decision.gate, "confirm")
  assert_eq(decision.reasonCode, "replay_hold_low_confidence")
  assert_false(decision.suppressed)
}

///|
test "personal goal advance gate blocks long failure streaks even with positive replay" {
  let decision = @constraint.selectPersonalGoalAdvanceGate({
    goalId: "goal-3",
    replayVerdict: "promising",
    replayConfidence: 70,
    recentFailureStreak: 3,
    judgedAttempts: 12,
    failedAttempts: 8,
    successRate: 33,
  })
  assert_eq(decision.gate, "block")
  assert_eq(decision.reasonCode, "failure_streak")
  assert_eq(decision.confidence, 84)
  assert_true(decision.suppressed)
}

///|
test "personal goal advance gate asks for confirmation on unclear or weak history" {
  let uncertain = @constraint.selectPersonalGoalAdvanceGate({
    goalId: "goal-4",
    replayVerdict: "inconclusive",
    replayConfidence: 60,
    recentFailureStreak: 0,
    judgedAttempts: 9,
    failedAttempts: 4,
    successRate: 56,
  })
  assert_eq(uncertain.gate, "confirm")
  assert_eq(uncertain.reasonCode, "replay_uncertain")
  assert_false(uncertain.suppressed)

  let weak = @constraint.selectPersonalGoalAdvanceGate({
    goalId: "goal-5",
    replayVerdict: "insufficient",
    replayConfidence: 40,
    recentFailureStreak: 2,
    judgedAttempts: 0,
    failedAttempts: 3,
    successRate: 0,
  })
  assert_eq(weak.gate, "confirm")
  assert_eq(weak.reasonCode, "weak_history")
  assert_false(weak.suppressed)
}

///|
test "personal goal advance gate allows advancement when evidence is neutral or positive" {
  let promising = @constraint.selectPersonalGoalAdvanceGate({
    goalId: "goal-6",
    replayVerdict: "promising",
    replayConfidence: 78,
    recentFailureStreak: 0,
    judgedAttempts: 11,
    failedAttempts: 3,
    successRate: 73,
  })
  assert_eq(promising.gate, "allow")
  assert_eq(promising.reasonCode, "evidence_ok")
  assert_eq(promising.confidence, 78)
  assert_false(promising.suppressed)

  let sparse = @constraint.selectPersonalGoalAdvanceGate({
    goalId: "goal-7",
    replayVerdict: "insufficient",
    replayConfidence: 50,
    recentFailureStreak: 1,
    judgedAttempts: 0,
    failedAttempts: 1,
    successRate: 60,
  })
  assert_eq(sparse.gate, "allow")
  assert_eq(sparse.reasonCode, "evidence_ok")
}

///|
test "personal reminder cadence gate blocks cadence reduction on negative replay" {
  let blocked = @constraint.selectPersonalReminderCadenceGate({
    replayVerdict: "not_beneficial",
    replayConfidence: 74,
    judgedDays: 10,
    matchedDays: 6,
    mismatchDays: 4,
    requestedCadenceWeeks: 2,
    lowFrequencyNote: false,
  })
  assert_eq(blocked.cadenceWeeks, 1)
  assert_eq(blocked.gate, "block")
  assert_eq(blocked.reasonCode, "replay_hold")
  assert_eq(blocked.confidence, 74)
  assert_false(blocked.reduced)

  let confirm = @constraint.selectPersonalReminderCadenceGate({
    replayVerdict: "not_beneficial",
    replayConfidence: 48,
    judgedDays: 10,
    matchedDays: 6,
    mismatchDays: 4,
    requestedCadenceWeeks: 2,
    lowFrequencyNote: false,
  })
  assert_eq(confirm.cadenceWeeks, 1)
  assert_eq(confirm.gate, "confirm")
  assert_eq(confirm.reasonCode, "replay_hold_low_confidence")
  assert_false(confirm.reduced)

  let promising = @constraint.selectPersonalReminderCadenceGate({
    replayVerdict: "promising",
    replayConfidence: 72,
    judgedDays: 10,
    matchedDays: 6,
    mismatchDays: 4,
    requestedCadenceWeeks: 2,
    lowFrequencyNote: false,
  })
  assert_eq(promising.cadenceWeeks, 2)
  assert_eq(promising.gate, "allow")
  assert_eq(promising.reasonCode, "replay_support")
  assert_true(promising.reduced)

  let keepWeekly = @constraint.selectPersonalReminderCadenceGate({
    replayVerdict: "promising",
    replayConfidence: 72,
    judgedDays: 10,
    matchedDays: 6,
    mismatchDays: 4,
    requestedCadenceWeeks: 1,
    lowFrequencyNote: false,
  })
  assert_eq(keepWeekly.cadenceWeeks, 1)
  assert_eq(keepWeekly.gate, "allow")
  assert_eq(keepWeekly.reasonCode, "keep_weekly")
  assert_false(keepWeekly.reduced)

  let explicit = @constraint.selectPersonalReminderCadenceGate({
    replayVerdict: "not_beneficial",
    replayConfidence: 80,
    judgedDays: 10,
    matchedDays: 6,
    mismatchDays: 4,
    requestedCadenceWeeks: 2,
    lowFrequencyNote: true,
  })
  assert_eq(explicit.cadenceWeeks, 2)
  assert_eq(explicit.gate, "allow")
  assert_eq(explicit.reasonCode, "explicit_low_frequency_request")
  assert_true(explicit.reduced)

  let thin = @constraint.selectPersonalReminderCadenceGate({
    replayVerdict: "insufficient",
    replayConfidence: 42,
    judgedDays: 5,
    matchedDays: 4,
    mismatchDays: 1,
    requestedCadenceWeeks: 2,
    lowFrequencyNote: false,
  })
  assert_eq(thin.cadenceWeeks, 2)
  assert_eq(thin.gate, "allow")
  assert_eq(thin.reasonCode, "replay_insufficient")
  assert_true(thin.reduced)

  let uncertain = @constraint.selectPersonalReminderCadenceGate({
    replayVerdict: "inconclusive",
    replayConfidence: 55,
    judgedDays: 10,
    matchedDays: 6,
    mismatchDays: 4,
    requestedCadenceWeeks: 2,
    lowFrequencyNote: false,
  })
  assert_eq(uncertain.cadenceWeeks, 2)
  assert_eq(uncertain.gate, "allow")
  assert_eq(uncertain.reasonCode, "replay_inconclusive")
  assert_true(uncertain.reduced)
}
