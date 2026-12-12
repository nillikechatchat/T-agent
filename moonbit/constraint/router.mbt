///|
pub(all) struct RouteCandidateMetrics {
  id : String
  providerId : String
  modelName : String
  taskType : String
  priority : Int32
  recentCalls : Int32
  successRate : Double
  avgLatencyMs : Double
  consecutiveFailures : Int32
  costPer1kTokens : Double
  enabled : Bool
}

///|
pub(all) struct RouteCandidateScore {
  id : String
  providerId : String
  modelName : String
  score : Double
  healthy : Bool
  reason : String
}

///|
pub(all) struct RouteSelectionResult {
  selectedId : String
  selectedProviderId : String
  selectedModelName : String
  strategy : String
  ranked : Array[RouteCandidateScore]
}

///|
fn clamp01(value : Double) -> Double {
  if value < 0.0 {
    0.0
  } else if value > 1.0 {
    1.0
  } else {
    value
  }
}

///|
fn round2(value : Double) -> Double {
  (value * 100.0 + 0.5).to_int().to_double() / 100.0
}

///|
pub fn scoreRouteCandidate(
  candidate : RouteCandidateMetrics,
  strategy : String,
  targetTaskType : String,
  totalCallsAcrossPool : Int32,
) -> RouteCandidateScore {
  if !candidate.enabled {
    return {
      id: candidate.id,
      providerId: candidate.providerId,
      modelName: candidate.modelName,
      score: -1.0,
      healthy: false,
      reason: "disabled",
    }
  }

  let healthy = candidate.consecutiveFailures < 3 &&
    candidate.successRate >= 0.3
  let taskBonus = if candidate.taskType == targetTaskType {
    15.0
  } else if candidate.taskType == "general" {
    5.0
  } else {
    0.0
  }

  let priorityNorm = clamp01(candidate.priority.to_double() / 100.0)
  let reliabilityNorm = clamp01(candidate.successRate)
  let latencyNorm = if candidate.avgLatencyMs <= 0.0 {
    0.85
  } else {
    clamp01(1.0 - candidate.avgLatencyMs / 10000.0)
  }
  let costNorm = if candidate.costPer1kTokens <= 0.0 {
    1.0
  } else {
    clamp01(1.0 - candidate.costPer1kTokens / 0.2)
  }

  let loadShare = if totalCallsAcrossPool > 0 {
    clamp01(
      candidate.recentCalls.to_double() / totalCallsAcrossPool.to_double(),
    )
  } else {
    0.0
  }
  let loadBalanceBonus = (1.0 - loadShare) * 15.0

  let baseScore = match strategy {
    "latency_first" =>
      latencyNorm * 55.0 +
      reliabilityNorm * 25.0 +
      priorityNorm * 10.0 +
      loadBalanceBonus * 0.5
    "cost_first" =>
      costNorm * 50.0 +
      reliabilityNorm * 25.0 +
      latencyNorm * 15.0 +
      priorityNorm * 10.0
    "round_robin" =>
      (1.0 - loadShare) * 60.0 + reliabilityNorm * 25.0 + priorityNorm * 15.0
    _ =>
      priorityNorm * 25.0 +
      reliabilityNorm * 35.0 +
      latencyNorm * 20.0 +
      costNorm * 10.0 +
      loadBalanceBonus
  }

  let failurePenalty = candidate.consecutiveFailures.to_double() * 22.0
  let rawScore = baseScore + taskBonus - failurePenalty
  let finalScore = if healthy {
    round2(if rawScore < 1.0 { 1.0 } else { rawScore })
  } else {
    round2(
      if rawScore > 5.0 {
        5.0
      } else if rawScore < 0.0 {
        0.0
      } else {
        rawScore
      },
    )
  }

  let reason = if !healthy {
    "circuit-degraded:consecutive-failures=" +
    candidate.consecutiveFailures.to_string()
  } else {
    "strategy=" +
    strategy +
    ",reliability=" +
    (reliabilityNorm * 100.0).to_int().to_string() +
    "%,load=" +
    (loadShare * 100.0).to_int().to_string() +
    "%"
  }

  {
    id: candidate.id,
    providerId: candidate.providerId,
    modelName: candidate.modelName,
    score: finalScore,
    healthy,
    reason,
  }
}

///|
pub fn selectOptimalRoute(
  candidates : Array[RouteCandidateMetrics],
  strategy : String,
  targetTaskType : String,
) -> RouteSelectionResult {
  let mut totalCalls = 0
  for item in candidates {
    if item.enabled && item.recentCalls > 0 {
      totalCalls = totalCalls + item.recentCalls
    }
  }

  let scored : Array[RouteCandidateScore] = []
  for item in candidates {
    if item.enabled {
      scored.push(
        scoreRouteCandidate(item, strategy, targetTaskType, totalCalls),
      )
    }
  }

  // Sort descending by (healthy first, then score)
  let count = scored.length()
  for i in 0..<count {
    let mut bestIdx = i
    let mut j = i + 1
    while j < count {
      let currentBest = scored[bestIdx]
      let challenger = scored[j]
      let challengerBetter = if challenger.healthy != currentBest.healthy {
        challenger.healthy
      } else {
        challenger.score > currentBest.score
      }
      if challengerBetter {
        bestIdx = j
      }
      j += 1
    }
    if bestIdx != i {
      let temp = scored[i]
      scored[i] = scored[bestIdx]
      scored[bestIdx] = temp
    }
  }

  if scored.is_empty() {
    {
      selectedId: "",
      selectedProviderId: "",
      selectedModelName: "",
      strategy,
      ranked: [],
    }
  } else {
    let top = scored[0]
    {
      selectedId: top.id,
      selectedProviderId: top.providerId,
      selectedModelName: top.modelName,
      strategy,
      ranked: scored,
    }
  }
}
