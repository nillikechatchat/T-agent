///|
pub(all) struct PersonalWeeklyRiskInput {
  currentDone : Int32
  currentSkipped : Int32
  previousDone : Int32
  previousSkipped : Int32
}

///|
pub(all) struct PersonalWeeklyRiskDecision {
  riskLevel : String
  reasonCode : String
  currentCompletionRate : Int32
  previousCompletionRate : Int32
  completionRateDelta : Int32
}

///|
pub(all) struct PersonalActionCandidate {
  id : String
  priority : String
  staleMinutes : Int32
  withinHour : Bool
}

///|
pub(all) struct PersonalDailyPlanInput {
  density : String
  focusMinutes : Int32
  doneCount : Int32
  skipCount : Int32
}

///|
pub(all) struct PersonalDailyPlanAdaptation {
  density : String
  focusMinutes : Int32
  applied : Bool
  reason : String
}

///|
priv struct RankedAction {
  score : Int32
  index : Int32
  id : String
}

///|
fn roundPercent(numerator : Int32, denominator : Int32) -> Int32 {
  if denominator <= 0 {
    0
  } else {
    (numerator * 200 + denominator) / (denominator * 2)
  }
}

///|
fn priorityBase(priority : String) -> Int32 {
  match priority {
    "urgent" => 1000
    "high" => 700
    "medium" => 400
    _ => 100
  }
}

///|
fn actionScore(candidate : PersonalActionCandidate) -> Int32 {
  let stale = if candidate.staleMinutes > 0 {
    let capped = if candidate.staleMinutes > 1800 {
      1800
    } else {
      candidate.staleMinutes
    }
    capped / 15
  } else {
    0
  }
  let staleBoost = if stale > 120 {
    120
  } else {
    stale
  }
  let dueBoost = if candidate.withinHour {
    150
  } else {
    0
  }
  priorityBase(candidate.priority) + staleBoost + dueBoost
}

///|
fn insertRanked(list : Array[RankedAction], item : RankedAction) -> Array[RankedAction] {
  let result : Array[RankedAction] = []
  let mut inserted = false
  for existing in list {
    if !inserted &&
      (item.score > existing.score ||
        (item.score == existing.score && item.index < existing.index)) {
      result.push(item)
      inserted = true
    }
    result.push(existing)
  }
  if !inserted {
    result.push(item)
  }
  result
}

///|
pub fn assessPersonalWeeklyRisk(
  input : PersonalWeeklyRiskInput,
) -> PersonalWeeklyRiskDecision {
  let currentJudged = input.currentDone + input.currentSkipped
  let previousJudged = input.previousDone + input.previousSkipped
  let currentRate = roundPercent(input.currentDone, currentJudged)
  let previousRate = roundPercent(input.previousDone, previousJudged)
  let delta = if currentJudged > 0 && previousJudged > 0 {
    currentRate - previousRate
  } else {
    0
  }
  let mut riskLevel = "none"
  let mut reasonCode = ""
  if currentJudged >= 2 && previousJudged >= 2 {
    if delta <= -20 {
      riskLevel = "risk"
      reasonCode = "weekly_drop_risk"
    } else if delta < 0 {
      riskLevel = "watch"
      reasonCode = "weekly_drop_watch"
    }
  }
  if riskLevel != "risk" && currentJudged >= 3 && currentRate < 50 {
    riskLevel = "risk"
    reasonCode = "low_completion_rate"
  }
  {
    riskLevel,
    reasonCode,
    currentCompletionRate: currentRate,
    previousCompletionRate: previousRate,
    completionRateDelta: delta,
  }
}

///|
pub fn rankPersonalActions(
  candidates : Array[PersonalActionCandidate],
) -> Array[String] {
  let mut sorted : Array[RankedAction] = []
  let mut index = 0
  for candidate in candidates {
    let item : RankedAction = {
      score: actionScore(candidate),
      index,
      id: candidate.id,
    }
    sorted = insertRanked(sorted, item)
    index += 1
  }
  let ordered : Array[String] = []
  for item in sorted {
    ordered.push(item.id)
  }
  ordered
}

///|
fn clampInt(value : Int32, lower : Int32, upper : Int32) -> Int32 {
  if value < lower {
    lower
  } else if value > upper {
    upper
  } else {
    value
  }
}

///|
fn densityIndex(density : String) -> Int32 {
  match density {
    "concise" => 0
    "detailed" => 2
    _ => 1
  }
}

///|
fn densityLabel(index : Int32) -> String {
  match index {
    0 => "concise"
    2 => "detailed"
    _ => "standard"
  }
}

///|
pub fn adaptPersonalDailyPlan(
  input : PersonalDailyPlanInput,
) -> PersonalDailyPlanAdaptation {
  let currentIndex = densityIndex(input.density)
  let baseFocus = clampInt(input.focusMinutes, 20, 90)
  if input.skipCount >= 2 && input.skipCount > input.doneCount {
    let nextIndex = if currentIndex > 0 { currentIndex - 1 } else { 0 }
    {
      density: densityLabel(nextIndex),
      focusMinutes: clampInt(baseFocus - 10, 20, 90),
      applied: true,
      reason: "skip_streak",
    }
  } else if input.doneCount >= 2 && input.doneCount > input.skipCount {
    let nextIndex = if currentIndex < 2 { currentIndex + 1 } else { 2 }
    {
      density: densityLabel(nextIndex),
      focusMinutes: clampInt(baseFocus + 10, 20, 90),
      applied: true,
      reason: "done_streak",
    }
  } else {
    {
      density: densityLabel(currentIndex),
      focusMinutes: baseFocus,
      applied: false,
      reason: "balanced",
    }
  }
}
