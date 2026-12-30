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
