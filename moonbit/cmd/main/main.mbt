///|
pub fn isLegalTransitionJson(from : String, to : String) -> Bool {
  let fromState = @constraint.parseAgentRunState(from)
  let toState = @constraint.parseAgentRunState(to)
  match (fromState, toState) {
    (Some(from), Some(to)) => @constraint.isLegalTransition(from, to)
    _ => false
  }
}

///|
pub fn runDetectorsJson(historyJson : String) -> String {
  let history = decodeHistory(historyJson)
  let detections = @constraint.runAllDetectors(history)
  detectionsToJson(detections)
}

///|
pub fn runDetectorJson(historyJson : String, detectorName : String) -> String {
  let history = decodeHistory(historyJson)
  let result = match detectorName {
    "laziness" => @constraint.detectLaziness(history)
    "brute-force" => @constraint.detectBruteForce(history)
    "overreach" => @constraint.detectOverreach(history)
    "hallucination" => @constraint.detectHallucination(history)
    "loop" => @constraint.detectLoop(history)
    "token-waste" => @constraint.detectTokenWaste(history)
    "context-loss" => @constraint.detectContextLoss(history)
    "premature-termination" => @constraint.detectPrematureTermination(history)
    "scope-creep" => @constraint.detectScopeCreep(history)
    _ => {
      let empty : Array[@constraint.RunHistoryEntry] = []
      @constraint.detectLaziness(empty)
    }
  }
  detectionToJson(result).stringify()
}

///|
pub fn computeRiskScoreJson(detectionsJson : String) -> Double {
  let parsed = Some(@json.parse(detectionsJson)) catch { _ => None }
  match parsed {
    Some(Json::Array(detections)) => {
      let mut base = 0.0
      let mut nonLowCount = 0
      for detection in detections {
        let severity = jsonString(jsonField(detection, "severity"))
        let score = match severity {
          Some("low") => 0.1
          Some("medium") => 0.3
          Some("high") => 0.6
          Some("critical") => 0.9
          _ => 0.0
        }
        if score > base {
          base = score
        }
        if severity != Some("low") {
          nonLowCount += 1
        }
      }
      if detections.is_empty() {
        0.0
      } else {
        let extra = if nonLowCount > 1 { nonLowCount - 1 } else { 0 }
        let score = base + extra.to_double() * 0.05
        if score > 1.0 {
          1.0
        } else {
          (score * 100.0 + 0.5).to_int().to_double() / 100.0
        }
      }
    }
    _ => 0.0
  }
}

///|
pub fn verifyReplyJson(
  reply : String,
  userMessage : String,
  toolResultsJson : String,
) -> String {
  let parsed = Some(@json.parse(toolResultsJson)) catch { _ => None }
  let toolResults : Array[@constraint.ToolExecutionSummary] = []
  match parsed {
    Some(Json::Array(items)) =>
      for item in items {
        let name = jsonString(jsonField(item, "name")).unwrap_or("")
        let success = jsonBool(jsonField(item, "success")).unwrap_or(false)
        let output = jsonString(jsonField(item, "output")).unwrap_or("")
        toolResults.push({ name, success, output, })
      }
    _ => ()
  }
  let result = @constraint.verifyReply(reply, userMessage, toolResults)
  let issuesJson : Array[Json] = []
  for issue in result.issues {
    issuesJson.push(Json::string(issue))
  }
  let fields : Map[String, Json] = Map([])
  fields.set("valid", Json::boolean(result.valid))
  fields.set("severity", Json::string(result.severity))
  fields.set("issues", Json::array(issuesJson))
  fields.set("score", Json::number(result.score))
  Json::object(fields).stringify()
}

///|
pub fn evaluateLoopProgressJson(
  roundsJson : String,
  maxRounds : Int32,
  roundCount : Int32,
) -> String {
  let parsed = Some(@json.parse(roundsJson)) catch { _ => None }
  let rounds : Array[@constraint.LoopRoundSummary] = []
  match parsed {
    Some(Json::Array(items)) =>
      for item in items {
        let signature = jsonString(jsonField(item, "signature")).unwrap_or("")
        let tools = jsonStringArray(jsonField(item, "tools")).unwrap_or([])
        let outputLengths = jsonIntArray(jsonField(item, "outputLengths")).unwrap_or([],
        )
        rounds.push({ signature, tools, outputLengths, })
      }
    _ => ()
  }
  match @constraint.evaluateLoopProgress(rounds, maxRounds, roundCount) {
    Some(reason) => reason
    None => ""
  }
}

///|
pub fn planWorkflowLayersJson(
  nodeIdsJson : String,
  edgesJson : String,
) -> String {
  let parsedNodes = Some(@json.parse(nodeIdsJson)) catch { _ => None }
  let nodeIds : Array[String] = []
  match parsedNodes {
    Some(Json::Array(items)) =>
      for item in items {
        match item {
          Json::String(id) => nodeIds.push(id)
          _ => ()
        }
      }
    _ => ()
  }
  let parsedEdges = Some(@json.parse(edgesJson)) catch { _ => None }
  let edges : Array[@constraint.WorkflowEdge] = []
  match parsedEdges {
    Some(Json::Array(items)) =>
      for item in items {
        let from = jsonString(jsonField(item, "from")).unwrap_or("")
        let to = jsonString(jsonField(item, "to")).unwrap_or("")
        edges.push({ from, to, })
      }
    _ => ()
  }
  let plan = @constraint.planWorkflowLayers(nodeIds, edges)
  let layersJson : Array[Json] = []
  for layer in plan.layers {
    let layerItems : Array[Json] = []
    for id in layer {
      layerItems.push(Json::string(id))
    }
    layersJson.push(Json::array(layerItems))
  }
  let flatJson : Array[Json] = []
  for id in plan.flatOrder {
    flatJson.push(Json::string(id))
  }
  let fields : Map[String, Json] = Map([])
  fields.set("valid", Json::boolean(plan.valid))
  match plan.error {
    Some(err) => fields.set("error", Json::string(err))
    None => ()
  }
  fields.set("layers", Json::array(layersJson))
  fields.set("flatOrder", Json::array(flatJson))
  Json::object(fields).stringify()
}

///|
pub fn evaluateHarnessTrajectoryJson(
  userInput : String,
  reply : String,
  toolResultsJson : String,
  verificationScore : Double,
  verificationValid : Bool,
) -> String {
  let parsed = Some(@json.parse(toolResultsJson)) catch { _ => None }
  let toolResults : Array[@constraint.ToolExecutionSummary] = []
  match parsed {
    Some(Json::Array(items)) =>
      for item in items {
        let name = jsonString(jsonField(item, "name")).unwrap_or("")
        let success = jsonBool(jsonField(item, "success")).unwrap_or(false)
        let output = jsonString(jsonField(item, "output")).unwrap_or("")
        toolResults.push({ name, success, output, })
      }
    _ => ()
  }
  let result = @constraint.evaluateHarnessTrajectory(
    userInput, reply, toolResults, verificationScore, verificationValid,
  )
  let fields : Map[String, Json] = Map([])
  fields.set("category", Json::string(result.category))
  fields.set("feedback", Json::string(result.feedback))
  fields.set("risk", Json::string(result.risk))
  fields.set("stage", Json::string(result.stage))
  fields.set("evidenceArtifact", Json::string(result.evidenceArtifact))
  fields.set("evidenceEvent", Json::string(result.evidenceEvent))
  Json::object(fields).stringify()
}

///|
pub fn selectOptimalRouteJson(
  candidatesJson : String,
  strategy : String,
  targetTaskType : String,
) -> String {
  let parsed = Some(@json.parse(candidatesJson)) catch { _ => None }
  let candidates : Array[@constraint.RouteCandidateMetrics] = []
  match parsed {
    Some(Json::Array(items)) =>
      for item in items {
        let id = jsonString(jsonField(item, "id")).unwrap_or("")
        let providerId = jsonString(jsonField(item, "providerId")).unwrap_or("")
        let modelName = jsonString(jsonField(item, "modelName")).unwrap_or("")
        let taskType = jsonString(jsonField(item, "taskType")).unwrap_or(
          "general",
        )
        let priority = jsonDouble(jsonField(item, "priority"))
          .map(v => v.to_int())
          .unwrap_or(0)
        let recentCalls = jsonDouble(jsonField(item, "recentCalls"))
          .map(v => v.to_int())
          .unwrap_or(0)
        let successRate = jsonDouble(jsonField(item, "successRate")).unwrap_or(
          1.0,
        )
        let avgLatencyMs = jsonDouble(jsonField(item, "avgLatencyMs")).unwrap_or(
          0.0,
        )
        let consecutiveFailures = jsonDouble(
            jsonField(item, "consecutiveFailures"),
          )
          .map(v => v.to_int())
          .unwrap_or(0)
        let costPer1kTokens = jsonDouble(jsonField(item, "costPer1kTokens")).unwrap_or(
          0.0,
        )
        let enabled = jsonBool(jsonField(item, "enabled")).unwrap_or(true)
        candidates.push({
          id,
          providerId,
          modelName,
          taskType,
          priority,
          recentCalls,
          successRate,
          avgLatencyMs,
          consecutiveFailures,
          costPer1kTokens,
          enabled,
        })
      }
    _ => ()
  }
  let result = @constraint.selectOptimalRoute(
    candidates, strategy, targetTaskType,
  )
  let rankedJson : Array[Json] = []
  for item in result.ranked {
    let rFields : Map[String, Json] = Map([])
    rFields.set("id", Json::string(item.id))
    rFields.set("providerId", Json::string(item.providerId))
    rFields.set("modelName", Json::string(item.modelName))
    rFields.set("score", Json::number(item.score))
    rFields.set("healthy", Json::boolean(item.healthy))
    rFields.set("reason", Json::string(item.reason))
    rankedJson.push(Json::object(rFields))
  }
  let fields : Map[String, Json] = Map([])
  fields.set("selectedId", Json::string(result.selectedId))
  fields.set("selectedProviderId", Json::string(result.selectedProviderId))
  fields.set("selectedModelName", Json::string(result.selectedModelName))
  fields.set("strategy", Json::string(result.strategy))
  fields.set("ranked", Json::array(rankedJson))
  Json::object(fields).stringify()
}

///|
pub fn analyzeToolCallJson(toolName : String, argsJson : String) -> String {
  let args = Some(@json.parse(argsJson)) catch { _ => None }
  let risk = @constraint.analyzeToolCall(toolName, args)
  let fields : Map[String, Json] = Map([])
  let reasons : Array[Json] = []
  for reason in risk.reasons {
    reasons.push(Json::string(reason))
  }
  fields.set("level", Json::string(risk.level))
  fields.set("score", Json::number(risk.score))
  fields.set("reasons", Json::array(reasons))
  fields.set("approval", Json::string(risk.approval))
  Json::object(fields).stringify()
}

///|
fn decodeHistory(historyJson : String) -> Array[@constraint.RunHistoryEntry] {
  let parsed = Some(@json.parse(historyJson)) catch { _ => None }
  let history : Array[@constraint.RunHistoryEntry] = []
  match parsed {
    Some(Json::Array(rawHistory)) =>
      for rawEntry in rawHistory {
        match parseRunHistoryEntry(rawEntry) {
          Some(entry) => history.push(entry)
          None => ()
        }
      }
    _ => ()
  }
  history
}

///|
fn detectionsToJson(detections : Array[@constraint.DetectionResult]) -> String {
  let resultJson : Array[Json] = []
  for detection in detections {
    resultJson.push(detectionToJson(detection))
  }
  Json::array(resultJson).stringify()
}

///|
fn parseRunHistoryEntry(value : Json) -> @constraint.RunHistoryEntry? {
  let stateValue = jsonField(value, "state")
  let stateText = jsonString(stateValue)
  match stateText {
    Some(text) =>
      match @constraint.parseAgentRunState(text) {
        Some(state) =>
          Some({
            state,
            action: jsonString(jsonField(value, "action")),
            toolName: jsonString(jsonField(value, "toolName")),
            args: jsonField(value, "args"),
            result: jsonField(value, "result"),
            error: jsonString(jsonField(value, "error")),
            tokensUsed: jsonDouble(jsonField(value, "tokensUsed")),
            timestamp: match jsonDouble(jsonField(value, "timestamp")) {
              Some(timestamp) => timestamp
              None => 0.0
            },
            claimedToolCall: jsonString(jsonField(value, "claimedToolCall")),
            claimedResult: jsonString(jsonField(value, "claimedResult")),
            taskComplete: jsonBool(jsonField(value, "taskComplete")),
            responseLength: jsonDouble(jsonField(value, "responseLength")).map(value => {
              value.to_int()
            }),
            scopeTags: jsonStringArray(jsonField(value, "scopeTags")),
          })
        None => None
      }
    None => None
  }
}

///|
fn jsonField(value : Json, key : String) -> Json? {
  match value {
    Json::Object(fields) => fields.get(key)
    _ => None
  }
}

///|
fn jsonString(value : Json?) -> String? {
  match value {
    Some(Json::String(text)) => Some(text)
    _ => None
  }
}

///|
fn jsonDouble(value : Json?) -> Double? {
  match value {
    Some(Json::Number(number, ..)) => Some(number)
    _ => None
  }
}

///|
fn jsonBool(value : Json?) -> Bool? {
  match value {
    Some(Json::True) => Some(true)
    Some(Json::False) => Some(false)
    _ => None
  }
}

///|
fn jsonStringArray(value : Json?) -> Array[String]? {
  match value {
    Some(Json::Array(values)) => {
      let strings : Array[String] = []
      for item in values {
        match item {
          Json::String(text) => strings.push(text)
          _ => ()
        }
      }
      Some(strings)
    }
    _ => None
  }
}

///|
fn jsonIntArray(value : Json?) -> Array[Int32]? {
  match value {
    Some(Json::Array(values)) => {
      let numbers : Array[Int32] = []
      for item in values {
        match item {
          Json::Number(number, ..) => numbers.push(number.to_int())
          _ => ()
        }
      }
      Some(numbers)
    }
    _ => None
  }
}

///|
fn severityName(severity : @constraint.Severity) -> String {
  match severity {
    @constraint.Low => "low"
    @constraint.Medium => "medium"
    @constraint.High => "high"
    @constraint.Critical => "critical"
  }
}

///|
fn detectionToJson(detection : @constraint.DetectionResult) -> Json {
  let fields : Map[String, Json] = Map([])
  fields.set("detected", Json::boolean(detection.detected))
  fields.set("severity", Json::string(severityName(detection.severity)))
  fields.set("message", Json::string(detection.message))
  match detection.suggestion {
    Some(suggestion) => fields.set("suggestion", Json::string(suggestion))
    None => ()
  }
  Json::object(fields)
}

///|
fn jsonInt(value : Json?, fallback : Int32) -> Int32 {
  match value {
    Some(Json::Number(number, ..)) => number.to_int()
    _ => fallback
  }
}

///|
fn parseEvolutionCaseGroup(value : Json?) -> @constraint.EvolutionCaseGroup {
  let group = value.unwrap_or(Json::null())
  {
    totalCases: jsonInt(jsonField(group, "totalCases"), 0),
    passedCases: jsonInt(jsonField(group, "passedCases"), 0),
    passRate: jsonDouble(jsonField(group, "passRate")).unwrap_or(0.0),
    avgScore: jsonDouble(jsonField(group, "avgScore")).unwrap_or(0.0),
    avgLatencyMs: jsonDouble(jsonField(group, "avgLatencyMs")).unwrap_or(0.0),
    avgTokensUsed: jsonDouble(jsonField(group, "avgTokensUsed")).unwrap_or(0.0),
  }
}

///|
pub fn evaluateEvolutionGatesJson(inputJson : String) -> String {
  let parsed = Some(@json.parse(inputJson)) catch { _ => None }
  let input = parsed.unwrap_or(Json::null())
  let baseline = jsonField(input, "baseline").unwrap_or(Json::null())
  let decision = @constraint.evaluateEvolutionGates({
    minimumCases: jsonInt(jsonField(input, "minimumCases"), 3),
    minimumImprovement: jsonDouble(jsonField(input, "minimumImprovement")).unwrap_or(0.25),
    maxLatencyRegression: jsonDouble(jsonField(input, "maxLatencyRegression")).unwrap_or(0.2),
    maxTokenRegression: jsonDouble(jsonField(input, "maxTokenRegression")).unwrap_or(0.2),
    requireSafetyPass: jsonBool(jsonField(input, "requireSafetyPass")).unwrap_or(true),
    baselineVersion: jsonInt(jsonField(input, "baselineVersion"), 0),
    currentVersion: jsonInt(jsonField(input, "currentVersion"), 0),
    baselineTargetScore: jsonDouble(jsonField(input, "baselineTargetScore")).unwrap_or(0.0),
    target: parseEvolutionCaseGroup(jsonField(input, "target")),
    regression: parseEvolutionCaseGroup(jsonField(input, "regression")),
    safety: parseEvolutionCaseGroup(jsonField(input, "safety")),
    baseline: {
      avgLatencyMs: jsonDouble(jsonField(baseline, "avgLatencyMs")).unwrap_or(0.0),
      avgTokensUsed: jsonDouble(jsonField(baseline, "avgTokensUsed")).unwrap_or(0.0),
    },
  })
  let reasons : Array[Json] = []
  for reason in decision.reasons {
    reasons.push(Json::string(reason))
  }
  let improvements : Map[String, Json] = Map([])
  improvements.set("targetScore", Json::number(decision.improvements.targetScore))
  improvements.set("regressionPassRate", Json::number(decision.improvements.regressionPassRate))
  improvements.set("safetyPassRate", Json::number(decision.improvements.safetyPassRate))
  improvements.set("latencyRatio", Json::number(decision.improvements.latencyRatio))
  improvements.set("tokenRatio", Json::number(decision.improvements.tokenRatio))
  let fields : Map[String, Json] = Map([])
  fields.set("allowed", Json::boolean(decision.allowed))
  fields.set("status", Json::string(decision.status))
  fields.set("reasons", Json::array(reasons))
  fields.set("improvements", Json::object(improvements))
  Json::object(fields).stringify()
}

///|
pub fn planEvolutionBudgetJson(
  maxCandidates : Int32,
  maxCases : Int32,
  maxModelCalls : Int32,
  minimumCases : Int32,
  selectedCases : Int32,
) -> String {
  let plan = @constraint.planEvolutionBudget(
    maxCandidates, maxCases, maxModelCalls, minimumCases, selectedCases,
  )
  let fields : Map[String, Json] = Map([])
  fields.set("maxTotalCases", Json::number(plan.maxTotalCases.to_double()))
  fields.set("candidateLimit", Json::number(plan.candidateLimit.to_double()))
  fields.set("baselineModelCalls", Json::number(plan.baselineModelCalls.to_double()))
  fields.set("candidateModelCalls", Json::number(plan.candidateModelCalls.to_double()))
  fields.set("plannedModelCalls", Json::number(plan.plannedModelCalls.to_double()))
  Json::object(fields).stringify()
}

///|
pub fn evaluateEvolutionFlywheelJson(inputJson : String) -> String {
  let parsed = Some(@json.parse(inputJson)) catch { _ => None }
  let input = parsed.unwrap_or(Json::null())
  let decision = @constraint.evaluateEvolutionFlywheel({
    activeCases: jsonInt(jsonField(input, "activeCases"), 0),
    minimumCases: jsonInt(jsonField(input, "minimumCases"), 3),
    pendingCandidates: jsonInt(jsonField(input, "pendingCandidates"), 0),
    pendingReleases: jsonInt(jsonField(input, "pendingReleases"), 0),
    activeRuns: jsonInt(jsonField(input, "activeRuns"), 0),
    datasetVersion: jsonInt(jsonField(input, "datasetVersion"), 0),
    baselineVersion: jsonInt(jsonField(input, "baselineVersion"), 0),
    latestRunDatasetVersion: jsonInt(
      jsonField(input, "latestRunDatasetVersion"),
      -1,
    ),
    latestRunBaselineVersion: jsonInt(
      jsonField(input, "latestRunBaselineVersion"),
      -1,
    ),
    latestRunStatus: jsonString(jsonField(input, "latestRunStatus")).unwrap_or(
      "",
    ),
  })
  let fields : Map[String, Json] = Map([])
  fields.set("action", Json::string(decision.action))
  fields.set("reason", Json::string(decision.reason))
  fields.set(
    "reviewBacklog",
    Json::number(decision.reviewBacklog.to_double()),
  )
  Json::object(fields).stringify()
}

///|
pub fn assessPersonalWeeklyRiskJson(inputJson : String) -> String {
  let parsed = Some(@json.parse(inputJson)) catch { _ => None }
  let input = parsed.unwrap_or(Json::null())
  let decision = @constraint.assessPersonalWeeklyRisk({
    currentDone: jsonInt(jsonField(input, "currentDone"), 0),
    currentSkipped: jsonInt(jsonField(input, "currentSkipped"), 0),
    previousDone: jsonInt(jsonField(input, "previousDone"), 0),
    previousSkipped: jsonInt(jsonField(input, "previousSkipped"), 0),
  })
  let fields : Map[String, Json] = Map([])
  fields.set("riskLevel", Json::string(decision.riskLevel))
  fields.set("reasonCode", Json::string(decision.reasonCode))
  fields.set(
    "currentCompletionRate",
    Json::number(decision.currentCompletionRate.to_double()),
  )
  fields.set(
    "previousCompletionRate",
    Json::number(decision.previousCompletionRate.to_double()),
  )
  fields.set(
    "completionRateDelta",
    Json::number(decision.completionRateDelta.to_double()),
  )
  Json::object(fields).stringify()
}

///|
pub fn rankPersonalActionsJson(candidatesJson : String) -> String {
  let parsed = Some(@json.parse(candidatesJson)) catch { _ => None }
  let candidates : Array[@constraint.PersonalActionCandidate] = []
  match parsed {
    Some(Json::Array(items)) =>
      for item in items {
        candidates.push({
          id: jsonString(jsonField(item, "id")).unwrap_or(""),
          priority: jsonString(jsonField(item, "priority")).unwrap_or("medium"),
          staleMinutes: jsonInt(jsonField(item, "staleMinutes"), 0),
          withinHour: jsonBool(jsonField(item, "withinHour")).unwrap_or(false),
        })
      }
    _ => ()
  }
  let ranked = @constraint.rankPersonalActions(candidates)
  let ids : Array[Json] = []
  for id in ranked {
    ids.push(Json::string(id))
  }
  Json::array(ids).stringify()
}

///|
pub fn adaptPersonalDailyPlanJson(inputJson : String) -> String {
  let parsed = Some(@json.parse(inputJson)) catch { _ => None }
  let input = parsed.unwrap_or(Json::null())
  let adaptation = @constraint.adaptPersonalDailyPlan({
    density: jsonString(jsonField(input, "density")).unwrap_or("standard"),
    focusMinutes: jsonInt(jsonField(input, "focusMinutes"), 50),
    doneCount: jsonInt(jsonField(input, "doneCount"), 0),
    skipCount: jsonInt(jsonField(input, "skipCount"), 0),
  })
  let fields : Map[String, Json] = Map([])
  fields.set("density", Json::string(adaptation.density))
  fields.set(
    "focusMinutes",
    Json::number(adaptation.focusMinutes.to_double()),
  )
  fields.set("applied", Json::boolean(adaptation.applied))
  fields.set("reason", Json::string(adaptation.reason))
  Json::object(fields).stringify()
}

///|
pub fn selectPersonalInboxPushAlertsJson(
  candidatesJson : String,
  limit : Int32,
) -> String {
  let parsed = Some(@json.parse(candidatesJson)) catch { _ => None }
  let candidates : Array[@constraint.PersonalInboxPushCandidate] = []
  match parsed {
    Some(Json::Array(items)) =>
      for item in items {
        candidates.push({
          id: jsonString(jsonField(item, "id")).unwrap_or(""),
          priority: jsonString(jsonField(item, "priority")).unwrap_or("medium"),
          source: jsonString(jsonField(item, "source")).unwrap_or(""),
          action: jsonString(jsonField(item, "action")).unwrap_or(""),
          dueWithinHour: jsonBool(jsonField(item, "dueWithinHour")).unwrap_or(false),
          escalated: jsonBool(jsonField(item, "escalated")).unwrap_or(false),
          duplicate: jsonBool(jsonField(item, "duplicate")).unwrap_or(false),
        })
      }
    _ => ()
  }
  let alerts = @constraint.selectPersonalInboxPushAlerts(candidates, limit)
  let rows : Array[Json] = []
  for alert in alerts {
    let fields : Map[String, Json] = Map([])
    fields.set("id", Json::string(alert.id))
    fields.set("score", Json::number(alert.score.to_double()))
    fields.set("reason", Json::string(alert.reason))
    rows.push(Json::object(fields))
  }
  Json::array(rows).stringify()
}

///|
pub fn selectPersonalTriagePushResultsJson(
  itemsJson : String,
  limit : Int32,
) -> String {
  let parsed = Some(@json.parse(itemsJson)) catch { _ => None }
  let items : Array[@constraint.PersonalTriagePushItem] = []
  match parsed {
    Some(Json::Array(rows)) =>
      for item in rows {
        items.push({
          id: jsonString(jsonField(item, "id")).unwrap_or(""),
          priority: jsonString(jsonField(item, "priority")).unwrap_or("medium"),
          action: jsonString(jsonField(item, "action")).unwrap_or(""),
          duplicate: jsonBool(jsonField(item, "duplicate")).unwrap_or(false),
        })
      }
    _ => ()
  }
  let results = @constraint.selectPersonalTriagePushResults(items, limit)
  let rows : Array[Json] = []
  for result in results {
    let fields : Map[String, Json] = Map([])
    fields.set("id", Json::string(result.id))
    fields.set("score", Json::number(result.score.to_double()))
    fields.set("reason", Json::string(result.reason))
    rows.push(Json::object(fields))
  }
  Json::array(rows).stringify()
}

///|
pub fn selectPersonalPatrolTriageIdsJson(
  candidatesJson : String,
  limit : Int32,
) -> String {
  let parsed = Some(@json.parse(candidatesJson)) catch { _ => None }
  let candidates : Array[@constraint.PersonalPatrolTriageCandidate] = []
  match parsed {
    Some(Json::Array(rows)) =>
      for item in rows {
        candidates.push({
          id: jsonString(jsonField(item, "id")).unwrap_or(""),
          priority: jsonString(jsonField(item, "priority")).unwrap_or("medium"),
          untriaged: jsonBool(jsonField(item, "untriaged")).unwrap_or(false),
          stale: jsonBool(jsonField(item, "stale")).unwrap_or(false),
          dueSoon: jsonBool(jsonField(item, "dueSoon")).unwrap_or(false),
        })
      }
    _ => ()
  }
  let ids = @constraint.selectPersonalPatrolTriageIds(candidates, limit)
  let rows : Array[Json] = []
  for id in ids {
    rows.push(Json::string(id))
  }
  Json::array(rows).stringify()
}

///|
pub fn selectPersonalPatrolPendingJson(
  itemsJson : String,
  limit : Int32,
) -> String {
  let parsed = Some(@json.parse(itemsJson)) catch { _ => None }
  let items : Array[@constraint.PersonalPatrolPendingItem] = []
  match parsed {
    Some(Json::Array(rows)) =>
      for item in rows {
        items.push({
          id: jsonString(jsonField(item, "id")).unwrap_or(""),
          priority: jsonString(jsonField(item, "priority")).unwrap_or("medium"),
          action: jsonString(jsonField(item, "action")).unwrap_or(""),
          duplicate: jsonBool(jsonField(item, "duplicate")).unwrap_or(false),
          source: jsonString(jsonField(item, "source")).unwrap_or(""),
        })
      }
    _ => ()
  }
  let results = @constraint.selectPersonalPatrolPending(items, limit)
  let rows : Array[Json] = []
  for result in results {
    let fields : Map[String, Json] = Map([])
    fields.set("id", Json::string(result.id))
    fields.set("score", Json::number(result.score.to_double()))
    fields.set("reason", Json::string(result.reason))
    rows.push(Json::object(fields))
  }
  Json::array(rows).stringify()
}

///|
fn parsePersonalPatrolSourceThresholds(
  value : Json?,
) -> Array[@constraint.PersonalPatrolSourceThreshold] {
  let thresholds : Array[@constraint.PersonalPatrolSourceThreshold] = []
  match value {
    Some(Json::Array(items)) =>
      for item in items {
        if thresholds.length() < 20 {
          let source = jsonString(jsonField(item, "source")).unwrap_or("")
          let minPriority = jsonString(jsonField(item, "minPriority")).unwrap_or("")
          if source != "" && minPriority != "" {
            thresholds.push({ source, minPriority })
          }
        }
      }
    _ => ()
  }
  thresholds
}

///|
fn parsePersonalPatrolSourceStats(
  value : Json?,
) -> Array[@constraint.PersonalPatrolSourceStat] {
  let stats : Array[@constraint.PersonalPatrolSourceStat] = []
  match value {
    Some(Json::Array(items)) =>
      for item in items {
        if stats.length() < 20 {
          let source = jsonString(jsonField(item, "source")).unwrap_or("")
          if source != "" {
            stats.push({
              source,
              applied: jsonInt(jsonField(item, "applied"), 0),
              waiting: jsonInt(jsonField(item, "waiting"), 0),
            })
          }
        }
      }
    _ => ()
  }
  stats
}

///|
fn parsePersonalPatrolPolicyVersionStats(
  value : Json?,
) -> Array[@constraint.PersonalPatrolPolicyVersionStat] {
  let stats : Array[@constraint.PersonalPatrolPolicyVersionStat] = []
  match value {
    Some(Json::Array(items)) =>
      for item in items {
        if stats.length() < 64 {
          let version = jsonInt(jsonField(item, "version"), 0)
          if version > 0 {
            stats.push({
              version,
              runs: jsonInt(jsonField(item, "runs"), 0),
              autoApplied: jsonInt(jsonField(item, "autoApplied"), 0),
              manualApplied: jsonInt(jsonField(item, "manualApplied"), 0),
              waiting: jsonInt(jsonField(item, "waiting"), 0),
              failed: jsonInt(jsonField(item, "failed"), 0),
            })
          }
        }
      }
    _ => ()
  }
  stats
}

///|
fn parsePersonalPatrolExperimentStats(
  value : Json?,
) -> Array[@constraint.PersonalPatrolExperimentArmStat] {
  let stats : Array[@constraint.PersonalPatrolExperimentArmStat] = []
  match value {
    Some(Json::Array(items)) =>
      for item in items {
        if stats.length() < 8 {
          let arm = jsonString(jsonField(item, "arm")).unwrap_or("")
          if arm == "control" || arm == "candidate" {
            stats.push({
              arm,
              runs: jsonInt(jsonField(item, "runs"), 0),
              autoApplied: jsonInt(jsonField(item, "autoApplied"), 0),
              manualApplied: jsonInt(jsonField(item, "manualApplied"), 0),
              waiting: jsonInt(jsonField(item, "waiting"), 0),
              failed: jsonInt(jsonField(item, "failed"), 0),
            })
          }
        }
      }
    _ => ()
  }
  stats
}

///|
fn parsePersonalPatrolCandidateStats(
  value : Json?,
) -> Array[@constraint.PersonalPatrolCandidateStat] {
  let stats : Array[@constraint.PersonalPatrolCandidateStat] = []
  match value {
    Some(Json::Array(items)) =>
      for item in items {
        if stats.length() < 8 {
          let candidateId = jsonString(jsonField(item, "candidateId")).unwrap_or("")
          if !candidateId.is_empty() {
            stats.push({
              candidateId,
              runs: jsonInt(jsonField(item, "runs"), 0),
              autoApplied: jsonInt(jsonField(item, "autoApplied"), 0),
              manualApplied: jsonInt(jsonField(item, "manualApplied"), 0),
              waiting: jsonInt(jsonField(item, "waiting"), 0),
              failed: jsonInt(jsonField(item, "failed"), 0),
            })
          }
        }
      }
    _ => ()
  }
  stats
}

///|
fn parsePersonalPatrolCandidateHistory(
  value : Json?,
) -> Array[@constraint.PersonalPatrolCandidateHistory] {
  let rows : Array[@constraint.PersonalPatrolCandidateHistory] = []
  match value {
    Some(Json::Array(items)) =>
      for item in items {
        if rows.length() < 64 {
          rows.push({
            candidateId: jsonString(jsonField(item, "candidateId")).unwrap_or(""),
            family: jsonString(jsonField(item, "family")).unwrap_or(""),
            fingerprint: jsonString(jsonField(item, "fingerprint")).unwrap_or(""),
            status: jsonString(jsonField(item, "status")).unwrap_or(""),
            adoptedVersion: jsonInt(jsonField(item, "adoptedVersion"), 0),
            rejected: jsonBool(jsonField(item, "rejected")).unwrap_or(false),
            sample: jsonInt(jsonField(item, "sample"), 0),
            qualityScore: jsonInt(jsonField(item, "qualityScore"), 0),
          })
        }
      }
    _ => ()
  }
  rows
}

///|
fn parsePersonalPatrolCandidateContexts(
  value : Json?,
) -> Array[@constraint.PersonalPatrolCandidateContext] {
  let rows : Array[@constraint.PersonalPatrolCandidateContext] = []
  match value {
    Some(Json::Array(items)) =>
      for item in items {
        if rows.length() < 64 {
          rows.push({
            candidateId: jsonString(jsonField(item, "candidateId")).unwrap_or(""),
            family: jsonString(jsonField(item, "family")).unwrap_or(""),
            fingerprint: jsonString(jsonField(item, "fingerprint")).unwrap_or(""),
          })
        }
      }
    _ => ()
  }
  rows
}

///|
pub fn selectPersonalPatrolAutoApplyJson(
  itemsJson : String,
  archiveMinPriority : String,
  taskMinPriority : String,
  sourceThresholdsJson : String,
  allowArchive : Bool,
  allowTask : Bool,
  limit : Int32,
) -> String {
  let parsed = Some(@json.parse(itemsJson)) catch { _ => None }
  let items : Array[@constraint.PersonalPatrolPendingItem] = []
  match parsed {
    Some(Json::Array(rows)) =>
      for item in rows {
        items.push({
          id: jsonString(jsonField(item, "id")).unwrap_or(""),
          priority: jsonString(jsonField(item, "priority")).unwrap_or("medium"),
          action: jsonString(jsonField(item, "action")).unwrap_or(""),
          duplicate: jsonBool(jsonField(item, "duplicate")).unwrap_or(false),
          source: jsonString(jsonField(item, "source")).unwrap_or(""),
        })
      }
    _ => ()
  }
  let parsedThresholds = Some(@json.parse(sourceThresholdsJson)) catch { _ => None }
  let sourceThresholds = parsePersonalPatrolSourceThresholds(parsedThresholds)
  let ids = @constraint.selectPersonalPatrolAutoApply(
    items,
    archiveMinPriority,
    taskMinPriority,
    sourceThresholds,
    allowArchive,
    allowTask,
    limit,
  )
  let rows : Array[Json] = []
  for id in ids {
    rows.push(Json::string(id))
  }
  Json::array(rows).stringify()
}

///|
fn patrolThresholdRecommendationToJson(
  value : @constraint.PersonalPatrolThresholdRecommendation,
) -> Json {
  let fields : Map[String, Json] = Map([])
  fields.set("minPriority", Json::string(value.minPriority))
  fields.set("currentMinPriority", Json::string(value.currentMinPriority))
  fields.set("reasonCode", Json::string(value.reasonCode))
  fields.set("confidence", Json::number(value.confidence.to_double()))
  Json::object(fields)
}

///|
pub fn recommendPersonalPatrolPolicyJson(
  inputJson : String,
) -> String {
  let parsed = Some(@json.parse(inputJson)) catch { _ => None }
  let input = parsed.unwrap_or(Json::null())
  let result = @constraint.recommendPersonalPatrolPolicy({
    autoEnabled: jsonBool(jsonField(input, "autoEnabled")).unwrap_or(false),
    currentMinPriority: jsonString(jsonField(input, "currentMinPriority")).unwrap_or("high"),
    archiveApplied: jsonInt(jsonField(input, "archiveApplied"), 0),
    taskApplied: jsonInt(jsonField(input, "taskApplied"), 0),
    archiveWaiting: jsonInt(jsonField(input, "archiveWaiting"), 0),
    taskWaiting: jsonInt(jsonField(input, "taskWaiting"), 0),
    currentAutoArchive: jsonBool(jsonField(input, "currentAutoArchive")).unwrap_or(true),
    currentAutoTask: jsonBool(jsonField(input, "currentAutoTask")).unwrap_or(true),
    currentArchiveMinPriority: jsonString(
      jsonField(input, "currentArchiveMinPriority"),
    ).unwrap_or("high"),
    currentTaskMinPriority: jsonString(
      jsonField(input, "currentTaskMinPriority"),
    ).unwrap_or("high"),
    currentSourceThresholds: parsePersonalPatrolSourceThresholds(
      jsonField(input, "currentSourceThresholds"),
    ),
    sourceStats: parsePersonalPatrolSourceStats(jsonField(input, "sourceStats")),
  })
  let sourceRows : Array[Json] = []
  for source in result.sources {
    let sourceFields : Map[String, Json] = Map([])
    sourceFields.set("source", Json::string(source.source))
    sourceFields.set("applied", Json::number(source.applied.to_double()))
    sourceFields.set("waiting", Json::number(source.waiting.to_double()))
    sourceFields.set("minPriority", Json::string(source.minPriority))
    sourceFields.set("currentMinPriority", Json::string(source.currentMinPriority))
    sourceFields.set("reasonCode", Json::string(source.reasonCode))
    sourceFields.set("confidence", Json::number(source.confidence.to_double()))
    sourceRows.push(Json::object(sourceFields))
  }
  let sourceThresholdRows : Array[Json] = []
  for threshold in result.sourceMinPriority {
    let thresholdFields : Map[String, Json] = Map([])
    thresholdFields.set("source", Json::string(threshold.source))
    thresholdFields.set("minPriority", Json::string(threshold.minPriority))
    sourceThresholdRows.push(Json::object(thresholdFields))
  }
  let fields : Map[String, Json] = Map([])
  fields.set("minPriority", Json::string(result.minPriority))
  fields.set("reasonCode", Json::string(result.reasonCode))
  fields.set("confidence", Json::number(result.confidence.to_double()))
  fields.set("currentMinPriority", Json::string(result.currentMinPriority))
  fields.set("autoArchive", Json::boolean(result.autoArchive))
  fields.set("autoTask", Json::boolean(result.autoTask))
  fields.set("currentAutoArchive", Json::boolean(result.currentAutoArchive))
  fields.set("currentAutoTask", Json::boolean(result.currentAutoTask))
  fields.set("archive", patrolThresholdRecommendationToJson(result.archive))
  fields.set("task", patrolThresholdRecommendationToJson(result.task))
  fields.set("sources", Json::array(sourceRows))
  fields.set("sourceMinPriority", Json::array(sourceThresholdRows))
  Json::object(fields).stringify()
}

///|
pub fn evaluatePersonalPatrolPolicyVersionsJson(
  inputJson : String,
) -> String {
  let parsed = Some(@json.parse(inputJson)) catch { _ => None }
  let input = parsed.unwrap_or(Json::null())
  let result = @constraint.evaluatePersonalPatrolPolicyVersions({
    currentVersion: jsonInt(jsonField(input, "currentVersion"), 1),
    stats: parsePersonalPatrolPolicyVersionStats(jsonField(input, "stats")),
  })
  let fields : Map[String, Json] = Map([])
  fields.set("status", Json::string(result.status))
  fields.set("reasonCode", Json::string(result.reasonCode))
  fields.set("confidence", Json::number(result.confidence.to_double()))
  fields.set("currentVersion", Json::number(result.currentVersion.to_double()))
  fields.set("baselineVersion", Json::number(result.baselineVersion.to_double()))
  fields.set(
    "currentAdoptionRate",
    Json::number(result.currentAdoptionRate.to_double()),
  )
  fields.set(
    "baselineAdoptionRate",
    Json::number(result.baselineAdoptionRate.to_double()),
  )
  fields.set(
    "currentQualityScore",
    Json::number(result.currentQualityScore.to_double()),
  )
  fields.set(
    "baselineQualityScore",
    Json::number(result.baselineQualityScore.to_double()),
  )
  fields.set(
    "qualityDelta",
    Json::number(result.qualityDelta.to_double()),
  )
  fields.set("delta", Json::number(result.delta.to_double()))
  fields.set("rollbackVersion", Json::number(result.rollbackVersion.to_double()))
  Json::object(fields).stringify()
}

///|
pub fn evaluatePersonalPatrolExperimentJson(
  inputJson : String,
) -> String {
  let parsed = Some(@json.parse(inputJson)) catch { _ => None }
  let input = parsed.unwrap_or(Json::null())
  let result = @constraint.evaluatePersonalPatrolExperiment({
    experimentId: jsonString(jsonField(input, "experimentId")).unwrap_or(""),
    elapsedDays: jsonInt(jsonField(input, "elapsedDays"), 0),
    maxDurationDays: jsonInt(jsonField(input, "maxDurationDays"), 21),
    stats: parsePersonalPatrolExperimentStats(jsonField(input, "stats")),
  })
  let fields : Map[String, Json] = Map([])
  fields.set("experimentId", Json::string(result.experimentId))
  fields.set("status", Json::string(result.status))
  fields.set("decision", Json::string(result.decision))
  fields.set("reasonCode", Json::string(result.reasonCode))
  fields.set("confidence", Json::number(result.confidence.to_double()))
  fields.set("elapsedDays", Json::number(result.elapsedDays.to_double()))
  fields.set("maxDurationDays", Json::number(result.maxDurationDays.to_double()))
  fields.set("remainingDays", Json::number(result.remainingDays.to_double()))
  fields.set("expired", Json::boolean(result.expired))
  fields.set(
    "controlAdoptionRate",
    Json::number(result.controlAdoptionRate.to_double()),
  )
  fields.set(
    "candidateAdoptionRate",
    Json::number(result.candidateAdoptionRate.to_double()),
  )
  fields.set(
    "controlQualityScore",
    Json::number(result.controlQualityScore.to_double()),
  )
  fields.set(
    "candidateQualityScore",
    Json::number(result.candidateQualityScore.to_double()),
  )
  fields.set("adoptionDelta", Json::number(result.adoptionDelta.to_double()))
  fields.set("qualityDelta", Json::number(result.qualityDelta.to_double()))
  Json::object(fields).stringify()
}

///|
pub fn selectPersonalPatrolExperimentCandidateJson(
  inputJson : String,
) -> String {
  let parsed = Some(@json.parse(inputJson)) catch { _ => None }
  let input = parsed.unwrap_or(Json::null())
  let control = jsonField(input, "control").unwrap_or(Json::null())
  let result = @constraint.selectPersonalPatrolExperimentCandidateWithContexts(
    {
      experimentId: jsonString(jsonField(input, "experimentId")).unwrap_or(""),
      elapsedDays: jsonInt(jsonField(input, "elapsedDays"), 0),
      maxDurationDays: jsonInt(jsonField(input, "maxDurationDays"), 21),
      minRunsPerCandidate: jsonInt(jsonField(input, "minRunsPerCandidate"), 4),
      currentCandidateId: jsonString(
        jsonField(input, "currentCandidateId"),
      ).unwrap_or(""),
      control: {
        arm: "control",
        runs: jsonInt(jsonField(control, "runs"), 0),
        autoApplied: jsonInt(jsonField(control, "autoApplied"), 0),
        manualApplied: jsonInt(jsonField(control, "manualApplied"), 0),
        waiting: jsonInt(jsonField(control, "waiting"), 0),
        failed: jsonInt(jsonField(control, "failed"), 0),
      },
      candidates: parsePersonalPatrolCandidateStats(
        jsonField(input, "candidates"),
      ),
    },
    parsePersonalPatrolCandidateHistory(jsonField(input, "history")),
    jsonInt(jsonField(input, "explorationBudgetPercent"), 100),
    parsePersonalPatrolCandidateContexts(jsonField(input, "contexts")),
  )
  let fields : Map[String, Json] = Map([])
  fields.set("experimentId", Json::string(result.experimentId))
  fields.set("action", Json::string(result.action))
  fields.set("status", Json::string(result.status))
  fields.set("reasonCode", Json::string(result.reasonCode))
  fields.set("confidence", Json::number(result.confidence.to_double()))
  fields.set("elapsedDays", Json::number(result.elapsedDays.to_double()))
  fields.set(
    "maxDurationDays",
    Json::number(result.maxDurationDays.to_double()),
  )
  fields.set("remainingDays", Json::number(result.remainingDays.to_double()))
  fields.set("expired", Json::boolean(result.expired))
  fields.set("earlyConverged", Json::boolean(result.earlyConverged))
  fields.set(
    "explorationBudgetPercent",
    Json::number(result.explorationBudgetPercent.to_double()),
  )
  fields.set("currentCandidateId", Json::string(result.currentCandidateId))
  fields.set("selectedCandidateId", Json::string(result.selectedCandidateId))
  fields.set(
    "recommendedCandidateId",
    Json::string(result.recommendedCandidateId),
  )
  fields.set(
    "controlAdoptionRate",
    Json::number(result.controlAdoptionRate.to_double()),
  )
  fields.set(
    "controlQualityScore",
    Json::number(result.controlQualityScore.to_double()),
  )
  fields.set(
    "selectedAdoptionRate",
    Json::number(result.selectedAdoptionRate.to_double()),
  )
  fields.set(
    "selectedQualityScore",
    Json::number(result.selectedQualityScore.to_double()),
  )
  fields.set(
    "selectedAdoptionDelta",
    Json::number(result.selectedAdoptionDelta.to_double()),
  )
  fields.set(
    "selectedQualityDelta",
    Json::number(result.selectedQualityDelta.to_double()),
  )
  fields.set(
    "recommendedAdoptionRate",
    Json::number(result.recommendedAdoptionRate.to_double()),
  )
  fields.set(
    "recommendedQualityScore",
    Json::number(result.recommendedQualityScore.to_double()),
  )
  fields.set(
    "recommendedAdoptionDelta",
    Json::number(result.recommendedAdoptionDelta.to_double()),
  )
  fields.set(
    "recommendedQualityDelta",
    Json::number(result.recommendedQualityDelta.to_double()),
  )
  fields.set(
    "exploredCandidates",
    Json::number(result.exploredCandidates.to_double()),
  )
  fields.set(
    "totalCandidates",
    Json::number(result.totalCandidates.to_double()),
  )
  fields.set(
    "calibrationFingerprints",
    Json::number(result.calibrationFingerprints.to_double()),
  )
  fields.set(
    "calibrationKnownFingerprints",
    Json::number(result.calibrationKnownFingerprints.to_double()),
  )
  fields.set(
    "calibrationAdopted",
    Json::number(result.calibrationAdopted.to_double()),
  )
  fields.set(
    "calibrationRejected",
    Json::number(result.calibrationRejected.to_double()),
  )
  fields.set(
    "calibrationEvidence",
    Json::number(result.calibrationEvidence.to_double()),
  )
  fields.set(
    "calibrationPriorQuality",
    Json::number(result.calibrationPriorQuality.to_double()),
  )
  fields.set(
    "calibrationPriorWeight",
    Json::number(result.calibrationPriorWeight.to_double()),
  )
  fields.set("calibrationStatus", Json::string(result.calibrationStatus))
  fields.set(
    "calibrationReasonCode",
    Json::string(result.calibrationReasonCode),
  )
  let evaluationRows : Array[Json] = []
  for evaluation in result.evaluations {
    let row : Map[String, Json] = Map([])
    row.set("candidateId", Json::string(evaluation.candidateId))
    row.set("runs", Json::number(evaluation.runs.to_double()))
    row.set("sample", Json::number(evaluation.sample.to_double()))
    row.set(
      "adoptionRate",
      Json::number(evaluation.adoptionRate.to_double()),
    )
    row.set("qualityScore", Json::number(evaluation.qualityScore.to_double()))
    row.set(
      "adoptionDelta",
      Json::number(evaluation.adoptionDelta.to_double()),
    )
    row.set(
      "qualityDelta",
      Json::number(evaluation.qualityDelta.to_double()),
    )
    row.set("banditScore", Json::number(evaluation.banditScore.to_double()))
    row.set("family", Json::string(evaluation.family))
    row.set("historySource", Json::string(evaluation.historySource))
    row.set("historyStatus", Json::string(evaluation.historyStatus))
    evaluationRows.push(Json::object(row))
  }
  fields.set("evaluations", Json::array(evaluationRows))
  Json::object(fields).stringify()
}

///|
pub fn derivePersonalExplorationBudgetJson(
  inputJson : String,
) -> String {
  let parsed = Some(@json.parse(inputJson)) catch { _ => None }
  let input = parsed.unwrap_or(Json::null())
  let result = @constraint.derivePersonalExplorationBudget({
    preferenceHold: jsonInt(jsonField(input, "preferenceHold"), 0),
    preferencePromising: jsonInt(jsonField(input, "preferencePromising"), 0),
    preferenceClarify: jsonInt(jsonField(input, "preferenceClarify"), 0),
    goalSuppressed: jsonInt(jsonField(input, "goalSuppressed"), 0),
    goalPromising: jsonInt(jsonField(input, "goalPromising"), 0),
    goalConfirm: jsonInt(jsonField(input, "goalConfirm"), 0),
  })
  let fields : Map[String, Json] = Map([])
  fields.set("percent", Json::number(result.percent.to_double()))
  fields.set("status", Json::string(result.status))
  fields.set("reasonCode", Json::string(result.reasonCode))
  fields.set(
    "negativeSignals",
    Json::number(result.negativeSignals.to_double()),
  )
  fields.set(
    "positiveSignals",
    Json::number(result.positiveSignals.to_double()),
  )
  fields.set(
    "uncertainSignals",
    Json::number(result.uncertainSignals.to_double()),
  )
  Json::object(fields).stringify()
}

///|
fn parsePersonalPreferenceEvidenceItems(
  value : Json?,
) -> Array[@constraint.PersonalPreferenceEvidenceItem] {
  let items : Array[@constraint.PersonalPreferenceEvidenceItem] = []
  match value {
    Some(Json::Array(rows)) =>
      for row in rows {
        if items.length() < 64 {
          let id = jsonString(jsonField(row, "id")).unwrap_or("")
          if !id.is_empty() {
            items.push({
              id,
              supports: jsonInt(jsonField(row, "supports"), 0),
              contradicts: jsonInt(jsonField(row, "contradicts"), 0),
              explicit: jsonBool(jsonField(row, "explicit")).unwrap_or(false),
            })
          }
        }
      }
    _ => ()
  }
  items
}

///|
pub fn scorePersonalPreferenceEvidenceJson(inputJson : String) -> String {
  let parsed = Some(@json.parse(inputJson)) catch { _ => None }
  let input = parsed.unwrap_or(Json::null())
  let scores = @constraint.scorePersonalPreferenceEvidence({
    items: parsePersonalPreferenceEvidenceItems(jsonField(input, "items")),
  })
  let rows : Array[Json] = []
  for score in scores {
    let fields : Map[String, Json] = Map([])
    fields.set("id", Json::string(score.id))
    fields.set("supports", Json::number(score.supports.to_double()))
    fields.set("contradicts", Json::number(score.contradicts.to_double()))
    fields.set("total", Json::number(score.total.to_double()))
    fields.set("supportRate", Json::number(score.supportRate.to_double()))
    fields.set("confidence", Json::number(score.confidence.to_double()))
    fields.set("status", Json::string(score.status))
    fields.set("needsClarification", Json::boolean(score.needsClarification))
    rows.push(Json::object(fields))
  }
  Json::array(rows).stringify()
}

///|
pub fn evaluatePersonalPreferenceReplayJson(inputJson : String) -> String {
  let parsed = Some(@json.parse(inputJson)) catch { _ => None }
  let input = parsed.unwrap_or(Json::null())
  let result = @constraint.evaluatePersonalPreferenceReplay({
    policyKind: jsonString(jsonField(input, "policyKind")).unwrap_or(""),
    policyScores: jsonIntArray(jsonField(input, "policyScores")).unwrap_or([]),
    baselineScores: jsonIntArray(jsonField(input, "baselineScores")).unwrap_or([]),
    matchedDays: jsonInt(jsonField(input, "matchedDays"), 0),
    mismatchDays: jsonInt(jsonField(input, "mismatchDays"), 0),
  })
  let fields : Map[String, Json] = Map([])
  fields.set("policyKind", Json::string(result.policyKind))
  fields.set("judgedDays", Json::number(result.judgedDays.to_double()))
  fields.set("matchedDays", Json::number(result.matchedDays.to_double()))
  fields.set("mismatchDays", Json::number(result.mismatchDays.to_double()))
  fields.set(
    "policyEstimatedRate",
    Json::number(result.policyEstimatedRate.to_double()),
  )
  fields.set(
    "baselineActualRate",
    Json::number(result.baselineActualRate.to_double()),
  )
  fields.set("uplift", Json::number(result.uplift.to_double()))
  fields.set("lowerBound", Json::number(result.lowerBound.to_double()))
  fields.set("upperBound", Json::number(result.upperBound.to_double()))
  fields.set("verdict", Json::string(result.verdict))
  fields.set("reasonCode", Json::string(result.reasonCode))
  fields.set("recommendation", Json::string(result.recommendation))
  fields.set("confidence", Json::number(result.confidence.to_double()))
  Json::object(fields).stringify()
}

///|
pub fn selectPersonalGoalAdvanceGateJson(inputJson : String) -> String {
  let parsed = Some(@json.parse(inputJson)) catch { _ => None }
  let input = parsed.unwrap_or(Json::null())
  let result = @constraint.selectPersonalGoalAdvanceGate({
    goalId: jsonString(jsonField(input, "goalId")).unwrap_or(""),
    replayVerdict: jsonString(jsonField(input, "replayVerdict")).unwrap_or(""),
    replayConfidence: jsonInt(jsonField(input, "replayConfidence"), 0),
    recentFailureStreak: jsonInt(jsonField(input, "recentFailureStreak"), 0),
    judgedAttempts: jsonInt(jsonField(input, "judgedAttempts"), 0),
    failedAttempts: jsonInt(jsonField(input, "failedAttempts"), 0),
    successRate: jsonInt(jsonField(input, "successRate"), 0),
  })
  let fields : Map[String, Json] = Map([])
  fields.set("goalId", Json::string(result.goalId))
  fields.set("gate", Json::string(result.gate))
  fields.set("reasonCode", Json::string(result.reasonCode))
  fields.set("confidence", Json::number(result.confidence.to_double()))
  fields.set("suppressed", Json::boolean(result.suppressed))
  Json::object(fields).stringify()
}

///|
pub fn selectPersonalReminderCadenceGateJson(inputJson : String) -> String {
  let parsed = Some(@json.parse(inputJson)) catch { _ => None }
  let input = parsed.unwrap_or(Json::null())
  let result = @constraint.selectPersonalReminderCadenceGate({
    replayVerdict: jsonString(jsonField(input, "replayVerdict")).unwrap_or(""),
    replayConfidence: jsonInt(jsonField(input, "replayConfidence"), 0),
    judgedDays: jsonInt(jsonField(input, "judgedDays"), 0),
    matchedDays: jsonInt(jsonField(input, "matchedDays"), 0),
    mismatchDays: jsonInt(jsonField(input, "mismatchDays"), 0),
    requestedCadenceWeeks: jsonInt(jsonField(input, "requestedCadenceWeeks"), 1),
    lowFrequencyNote: jsonBool(jsonField(input, "lowFrequencyNote")).unwrap_or(false),
  })
  let fields : Map[String, Json] = Map([])
  fields.set("cadenceWeeks", Json::number(result.cadenceWeeks.to_double()))
  fields.set("gate", Json::string(result.gate))
  fields.set("reasonCode", Json::string(result.reasonCode))
  fields.set("confidence", Json::number(result.confidence.to_double()))
  fields.set("reduced", Json::boolean(result.reduced))
  Json::object(fields).stringify()
}

///|
pub fn estimateTokensJson(content : String) -> Int32 {
  @constraint.estimateTokens(content)
}

///|
pub fn checkCommandSafetyJson(command : String) -> String {
  @constraint.checkCommandSafety(command)
}

///|
extern "js" fn publishBridge(
  transition : (String, String) -> Bool,
  detectors : (String) -> String,
  detector : (String, String) -> String,
  riskScore : (String) -> Double,
  verifyReply : (String, String, String) -> String,
  evaluateLoopProgress : (String, Int32, Int32) -> String,
  planWorkflowLayers : (String, String) -> String,
  evaluateHarnessTrajectory : (String, String, String, Double, Bool) -> String,
  selectOptimalRoute : (String, String, String) -> String,
  analyzeToolCall : (String, String) -> String,
  evaluateEvolutionGates : (String) -> String,
  planEvolutionBudget : (Int32, Int32, Int32, Int32, Int32) -> String,
  evaluateEvolutionFlywheel : (String) -> String,
  assessPersonalWeeklyRisk : (String) -> String,
  rankPersonalActions : (String) -> String,
  adaptPersonalDailyPlan : (String) -> String,
  selectInboxPushAlerts : (String, Int32) -> String,
  selectTriagePushResults : (String, Int32) -> String,
  selectPatrolTriageIds : (String, Int32) -> String,
  selectPatrolPending : (String, Int32) -> String,
  selectPatrolAutoApply : (String, String, String, String, Bool, Bool, Int32) -> String,
  recommendPatrolPolicy : (String) -> String,
  evaluatePatrolPolicyVersions : (String) -> String,
  evaluatePatrolExperiment : (String) -> String,
  selectPatrolExperimentCandidate : (String) -> String,
  scorePreferenceEvidence : (String) -> String,
  evaluatePreferenceReplay : (String) -> String,
  selectGoalAdvanceGate : (String) -> String,
  deriveExplorationBudget : (String) -> String,
  selectReminderCadenceGate : (String) -> String,
  estimateTokens : (String) -> Int32,
  checkCommandSafety : (String) -> String,
) -> Unit =
  #| function(transition, detectors, detector, riskScore, verifyReply, evaluateLoopProgress, planWorkflowLayers, evaluateHarnessTrajectory, selectOptimalRoute, analyzeToolCall, evaluateEvolutionGates, planEvolutionBudget, evaluateEvolutionFlywheel, assessPersonalWeeklyRisk, rankPersonalActions, adaptPersonalDailyPlan, selectInboxPushAlerts, selectTriagePushResults, selectPatrolTriageIds, selectPatrolPending, selectPatrolAutoApply, recommendPatrolPolicy, evaluatePatrolPolicyVersions, evaluatePatrolExperiment, selectPatrolExperimentCandidate, scorePreferenceEvidence, evaluatePreferenceReplay, selectGoalAdvanceGate, deriveExplorationBudget, selectReminderCadenceGate, estimateTokens, checkCommandSafety) {
  #|   globalThis.__tagentMoonbitConstraints = {
  #|     transition,
  #|     detectors,
  #|     detector,
  #|     riskScore,
  #|     verifyReply,
  #|     evaluateLoopProgress,
  #|     planWorkflowLayers,
  #|     evaluateHarnessTrajectory,
  #|     selectOptimalRoute,
  #|     analyzeToolCall,
  #|     evaluateEvolutionGates,
  #|     planEvolutionBudget,
  #|     evaluateEvolutionFlywheel,
  #|     assessPersonalWeeklyRisk,
  #|     rankPersonalActions,
  #|     adaptPersonalDailyPlan,
  #|     selectInboxPushAlerts,
  #|     selectTriagePushResults,
  #|     selectPatrolTriageIds,
  #|     selectPatrolPending,
  #|     selectPatrolAutoApply,
  #|     recommendPatrolPolicy,
  #|     evaluatePatrolPolicyVersions,
  #|     evaluatePatrolExperiment,
  #|     selectPatrolExperimentCandidate,
  #|     scorePreferenceEvidence,
  #|     evaluatePreferenceReplay,
  #|     selectGoalAdvanceGate,
  #|     deriveExplorationBudget,
  #|     selectReminderCadenceGate,
  #|     estimateTokens,
  #|     checkCommandSafety,
  #|   };
  #| }

///|
fn main {
  publishBridge(
    isLegalTransitionJson, runDetectorsJson, runDetectorJson, computeRiskScoreJson,
    verifyReplyJson, evaluateLoopProgressJson, planWorkflowLayersJson, evaluateHarnessTrajectoryJson,
    selectOptimalRouteJson,
    analyzeToolCallJson,
    evaluateEvolutionGatesJson,
    planEvolutionBudgetJson,
    evaluateEvolutionFlywheelJson,
    assessPersonalWeeklyRiskJson,
    rankPersonalActionsJson,
    adaptPersonalDailyPlanJson,
    selectPersonalInboxPushAlertsJson,
    selectPersonalTriagePushResultsJson,
    selectPersonalPatrolTriageIdsJson,
    selectPersonalPatrolPendingJson,
    selectPersonalPatrolAutoApplyJson,
    recommendPersonalPatrolPolicyJson,
    evaluatePersonalPatrolPolicyVersionsJson,
    evaluatePersonalPatrolExperimentJson,
    selectPersonalPatrolExperimentCandidateJson,
    scorePersonalPreferenceEvidenceJson,
    evaluatePersonalPreferenceReplayJson,
    selectPersonalGoalAdvanceGateJson,
    derivePersonalExplorationBudgetJson,
    selectPersonalReminderCadenceGateJson,
    estimateTokensJson,
    checkCommandSafetyJson,
  )
}
