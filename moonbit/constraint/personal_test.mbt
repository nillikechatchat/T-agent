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
    { id: "a", priority: "low", action: "archive", duplicate: false },
    { id: "b", priority: "medium", action: "task", duplicate: false },
    { id: "c", priority: "urgent", action: "archive", duplicate: true },
    { id: "d", priority: "high", action: "reply", duplicate: false },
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
    { id: "a", priority: "medium", action: "archive", duplicate: false },
    { id: "b", priority: "urgent", action: "reply", duplicate: false },
    { id: "c", priority: "high", action: "task", duplicate: false },
    { id: "d", priority: "high", action: "archive", duplicate: true },
    { id: "e", priority: "low", action: "task", duplicate: false },
    { id: "f", priority: "urgent", action: "archive", duplicate: false },
  ], "high", true, true, 5)
  assert_eq(ids.length(), 2)
  assert_eq(ids[0], "f")
  assert_eq(ids[1], "c")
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
  })
  assert_eq(insufficient.minPriority, "high")
  assert_eq(insufficient.reasonCode, "insufficient_data")
  assert_eq(insufficient.autoArchive, true)
  assert_eq(insufficient.autoTask, true)

  let gap = @constraint.recommendPersonalPatrolPolicy({
    autoEnabled: true,
    currentMinPriority: "high",
    archiveApplied: 1,
    taskApplied: 0,
    archiveWaiting: 6,
    taskWaiting: 1,
  })
  assert_eq(gap.minPriority, "medium")
  assert_eq(gap.reasonCode, "coverage_gap")
  assert_eq(gap.confidence, 35)
  assert_eq(gap.autoArchive, true)
  assert_eq(gap.autoTask, true)

  let balanced = @constraint.recommendPersonalPatrolPolicy({
    autoEnabled: true,
    currentMinPriority: "high",
    archiveApplied: 5,
    taskApplied: 2,
    archiveWaiting: 1,
    taskWaiting: 0,
  })
  assert_eq(balanced.minPriority, "high")
  assert_eq(balanced.reasonCode, "balanced")
  assert_eq(balanced.autoArchive, true)
  assert_eq(balanced.autoTask, true)

  let disabled = @constraint.recommendPersonalPatrolPolicy({
    autoEnabled: false,
    currentMinPriority: "medium",
    archiveApplied: 10,
    taskApplied: 0,
    archiveWaiting: 10,
    taskWaiting: 0,
  })
  assert_eq(disabled.minPriority, "medium")
  assert_eq(disabled.reasonCode, "policy_disabled")
  assert_eq(disabled.autoArchive, false)
  assert_eq(disabled.autoTask, false)
}
