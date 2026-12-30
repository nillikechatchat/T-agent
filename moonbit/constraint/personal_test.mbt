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
