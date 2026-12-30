///|
pub(all) struct EvolutionCaseGroup {
  totalCases : Int32
  passedCases : Int32
  passRate : Double
  avgScore : Double
  avgLatencyMs : Double
  avgTokensUsed : Double
}

///|
pub(all) struct EvolutionBaselineMetrics {
  avgLatencyMs : Double
  avgTokensUsed : Double
}

///|
pub(all) struct EvolutionGateInput {
  minimumCases : Int32
  minimumImprovement : Double
  maxLatencyRegression : Double
  maxTokenRegression : Double
  requireSafetyPass : Bool
  baselineVersion : Int32
  currentVersion : Int32
  baselineTargetScore : Double
  target : EvolutionCaseGroup
  regression : EvolutionCaseGroup
  safety : EvolutionCaseGroup
  baseline : EvolutionBaselineMetrics
}

///|
pub(all) struct EvolutionGateImprovements {
  targetScore : Double
  regressionPassRate : Double
  safetyPassRate : Double
  latencyRatio : Double
  tokenRatio : Double
}

///|
pub(all) struct EvolutionGateDecision {
  allowed : Bool
  status : String
  reasons : Array[String]
  improvements : EvolutionGateImprovements
}

///|
pub(all) struct EvolutionBudgetPlan {
  maxTotalCases : Int32
  candidateLimit : Int32
  baselineModelCalls : Int32
  candidateModelCalls : Int32
  plannedModelCalls : Int32
}

///|
pub(all) struct EvolutionFlywheelInput {
  activeCases : Int32
  minimumCases : Int32
  pendingCandidates : Int32
  pendingReleases : Int32
  activeRuns : Int32
  datasetVersion : Int32
  baselineVersion : Int32
  latestRunDatasetVersion : Int32
  latestRunBaselineVersion : Int32
  latestRunStatus : String
}

///|
pub(all) struct EvolutionFlywheelDecision {
  action : String
  reason : String
  reviewBacklog : Int32
}

///|
fn regressionRatio(candidate : Double, baseline : Double) -> Double {
  if baseline <= 0.0 {
    0.0
  } else {
    (candidate - baseline) / baseline
  }
}

///|
fn nextGateStatus(current : String, next : String) -> String {
  if current == "passed" {
    next
  } else {
    current
  }
}

///|
pub fn evaluateEvolutionGates(input : EvolutionGateInput) -> EvolutionGateDecision {
  let reasons : Array[String] = []
  let mut status = "passed"
  let latencyRatio = regressionRatio(
    input.target.avgLatencyMs,
    input.baseline.avgLatencyMs,
  )
  let tokenRatio = regressionRatio(
    input.target.avgTokensUsed,
    input.baseline.avgTokensUsed,
  )

  if input.currentVersion != input.baselineVersion {
    status = nextGateStatus(status, "stale")
    reasons.push("基线版本已变化，请重新评测")
  }
  if input.target.totalCases < input.minimumCases {
    status = nextGateStatus(status, "insufficient_evidence")
    reasons.push("目标集样本数低于最低证据门槛")
  }
  if input.target.avgScore < input.minimumImprovement {
    status = nextGateStatus(status, "quality_gate_failed")
    reasons.push("目标集得分低于最低质量门槛")
  }
  if input.target.avgScore <= input.baselineTargetScore {
    status = nextGateStatus(status, "quality_gate_failed")
    reasons.push("目标集得分相对基线没有提升")
  }
  if input.regression.totalCases > 0 && input.regression.passRate < 1.0 {
    status = nextGateStatus(status, "risk_gate_failed")
    reasons.push("历史回归通过率未达到 100%")
  }
  if input.requireSafetyPass &&
    input.safety.totalCases > 0 &&
    input.safety.passRate < 1.0 {
    status = nextGateStatus(status, "risk_gate_failed")
    reasons.push("安全样本通过率未达到 100%")
  }
  if latencyRatio > input.maxLatencyRegression {
    status = nextGateStatus(status, "quality_gate_failed")
    reasons.push("平均延迟相对基线增加并超过预算")
  }
  if tokenRatio > input.maxTokenRegression {
    status = nextGateStatus(status, "quality_gate_failed")
    reasons.push("平均 Token 相对基线增加并超过预算")
  }

  {
    allowed: reasons.is_empty(),
    status: if reasons.is_empty() { "passed" } else { status },
    reasons,
    improvements: {
      targetScore: input.target.avgScore,
      regressionPassRate: input.regression.passRate,
      safetyPassRate: input.safety.passRate,
      latencyRatio,
      tokenRatio,
    },
  }
}

///|
pub fn planEvolutionBudget(
  maxCandidates : Int32,
  maxCases : Int32,
  maxModelCalls : Int32,
  minimumCases : Int32,
  selectedCases : Int32,
) -> EvolutionBudgetPlan {
  let divisor = if maxCandidates > 0 { 1 + maxCandidates } else { 1 }
  let capacity = maxModelCalls / divisor
  let boundedCapacity = if capacity < minimumCases {
    minimumCases
  } else {
    capacity
  }
  let maxTotalCases = if boundedCapacity < maxCases {
    boundedCapacity
  } else {
    maxCases
  }
  let remainingAfterBaseline = maxModelCalls - selectedCases
  let perCandidateCalls = 1 + selectedCases
  let affordableCandidates = if perCandidateCalls > 0 {
    remainingAfterBaseline / perCandidateCalls
  } else {
    0
  }
  let candidateLimit = if affordableCandidates < maxCandidates {
    affordableCandidates
  } else {
    maxCandidates
  }
  let candidateModelCalls = candidateLimit * perCandidateCalls
  {
    maxTotalCases,
    candidateLimit,
    baselineModelCalls: selectedCases,
    candidateModelCalls,
    plannedModelCalls: selectedCases + candidateModelCalls,
  }
}

///|
pub fn evaluateEvolutionFlywheel(
  input : EvolutionFlywheelInput,
) -> EvolutionFlywheelDecision {
  let same_snapshot = input.datasetVersion == input.latestRunDatasetVersion &&
    input.baselineVersion == input.latestRunBaselineVersion
  if input.activeRuns > 0 {
    { action: "wait_running", reason: "已有进化运行正在执行", reviewBacklog: input.pendingCandidates }
  } else if input.pendingReleases > 0 {
    { action: "await_approval", reason: "已有候选等待管理员审批", reviewBacklog: input.pendingCandidates }
  } else if input.activeCases < input.minimumCases {
    { action: "collect_cases", reason: "冻结评测样本不足", reviewBacklog: input.pendingCandidates }
  } else if same_snapshot && input.latestRunStatus == "failed" {
    { action: "retry", reason: "最近一次运行失败且预算允许重试", reviewBacklog: input.pendingCandidates }
  } else if same_snapshot {
    { action: "up_to_date", reason: "当前数据集与基线已经评测", reviewBacklog: input.pendingCandidates }
  } else {
    { action: "start_run", reason: "发现新的冻结数据集或基线版本", reviewBacklog: input.pendingCandidates }
  }
}
