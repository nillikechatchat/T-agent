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

///|
pub(all) struct PersonalInboxPushCandidate {
  id : String
  priority : String
  source : String
  action : String
  dueWithinHour : Bool
  escalated : Bool
  duplicate : Bool
}

///|
pub(all) struct PersonalInboxPushAlert {
  id : String
  score : Int32
  reason : String
}

///|
pub(all) struct PersonalTriagePushItem {
  id : String
  priority : String
  action : String
  duplicate : Bool
}

///|
pub(all) struct PersonalTriagePushResult {
  id : String
  score : Int32
  reason : String
}

///|
priv struct RankedPushItem {
  score : Int32
  index : Int32
  id : String
  reason : String
}

///|
fn inboxPushSourceBoost(source : String) -> Int32 {
  match source {
    "email" => 80
    "calendar" => 70
    "matrix" => 60
    "webhook" => 50
    "document" => 30
    _ => 20
  }
}

///|
fn inboxPushEligible(candidate : PersonalInboxPushCandidate) -> Bool {
  if candidate.duplicate {
    false
  } else if candidate.action == "archive" || candidate.action == "merge" {
    false
  } else {
    priorityBase(candidate.priority) >= 700
  }
}

///|
fn inboxPushScore(candidate : PersonalInboxPushCandidate) -> Int32 {
  let mut boost = 0
  if candidate.escalated {
    boost += 160
  }
  if candidate.dueWithinHour {
    boost += 140
  }
  boost += inboxPushSourceBoost(candidate.source)
  let cappedBoost = if boost > 250 { 250 } else { boost }
  priorityBase(candidate.priority) + cappedBoost
}

///|
fn inboxPushReason(candidate : PersonalInboxPushCandidate) -> String {
  if candidate.priority == "urgent" {
    "urgent"
  } else if candidate.escalated {
    "escalated"
  } else if candidate.dueWithinHour {
    "due_soon"
  } else {
    "high_priority"
  }
}

///|
fn triagePushActionBoost(action : String) -> Int32 {
  match action {
    "reply" => 120
    "task" => 90
    "schedule" => 70
    _ => 0
  }
}

///|
fn triagePushReason(action : String) -> String {
  match action {
    "reply" => "reply_suggested"
    "task" => "task_suggested"
    "schedule" => "schedule_suggested"
    _ => ""
  }
}

///|
fn insertRankedPush(
  list : Array[RankedPushItem],
  item : RankedPushItem,
) -> Array[RankedPushItem] {
  let result : Array[RankedPushItem] = []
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
pub fn selectPersonalInboxPushAlerts(
  candidates : Array[PersonalInboxPushCandidate],
  limit : Int32,
) -> Array[PersonalInboxPushAlert] {
  let maxItems = clampInt(limit, 1, 20)
  let mut sorted : Array[RankedPushItem] = []
  let mut index = 0
  for candidate in candidates {
    if inboxPushEligible(candidate) {
      sorted = insertRankedPush(sorted, {
        score: inboxPushScore(candidate),
        index,
        id: candidate.id,
        reason: inboxPushReason(candidate),
      })
    }
    index += 1
  }
  let alerts : Array[PersonalInboxPushAlert] = []
  for entry in sorted {
    if alerts.length() < maxItems {
      alerts.push({ id: entry.id, score: entry.score, reason: entry.reason })
    }
  }
  alerts
}

///|
pub fn selectPersonalTriagePushResults(
  items : Array[PersonalTriagePushItem],
  limit : Int32,
) -> Array[PersonalTriagePushResult] {
  let maxItems = clampInt(limit, 1, 10)
  let mut sorted : Array[RankedPushItem] = []
  let mut index = 0
  for item in items {
    let boost = triagePushActionBoost(item.action)
    if !item.duplicate && boost > 0 && priorityBase(item.priority) >= 700 {
      sorted = insertRankedPush(sorted, {
        score: priorityBase(item.priority) + boost,
        index,
        id: item.id,
        reason: triagePushReason(item.action),
      })
    }
    index += 1
  }
  let results : Array[PersonalTriagePushResult] = []
  for entry in sorted {
    if results.length() < maxItems {
      results.push({ id: entry.id, score: entry.score, reason: entry.reason })
    }
  }
  results
}

///|
pub(all) struct PersonalPatrolTriageCandidate {
  id : String
  priority : String
  untriaged : Bool
  stale : Bool
  dueSoon : Bool
}

///|
pub(all) struct PersonalPatrolPendingItem {
  id : String
  priority : String
  action : String
  duplicate : Bool
  source : String
}

///|
pub(all) struct PersonalPatrolSourceThreshold {
  source : String
  minPriority : String
}

///|
pub fn selectPersonalPatrolTriageIds(
  candidates : Array[PersonalPatrolTriageCandidate],
  limit : Int32,
) -> Array[String] {
  let maxItems = clampInt(limit, 1, 10)
  let mut sorted : Array[RankedPushItem] = []
  let mut index = 0
  for candidate in candidates {
    if candidate.untriaged || candidate.stale {
      let mut score = priorityBase(candidate.priority)
      if candidate.dueSoon {
        score += 140
      }
      if candidate.untriaged {
        score += 80
      } else {
        score += 20
      }
      sorted = insertRankedPush(sorted, {
        score,
        index,
        id: candidate.id,
        reason: "",
      })
    }
    index += 1
  }
  let ids : Array[String] = []
  for entry in sorted {
    if ids.length() < maxItems {
      ids.push(entry.id)
    }
  }
  ids
}

///|
fn patrolActionBoost(action : String) -> Int32 {
  if action == "reply" {
    120
  } else if action == "task" {
    90
  } else if action == "schedule" {
    70
  } else if action == "merge" {
    60
  } else {
    0
  }
}

///|
pub fn selectPersonalPatrolPending(
  items : Array[PersonalPatrolPendingItem],
  limit : Int32,
) -> Array[PersonalTriagePushResult] {
  let maxItems = clampInt(limit, 1, 10)
  let mut sorted : Array[RankedPushItem] = []
  let mut index = 0
  for item in items {
    let action = if item.duplicate || item.action == "merge" {
      "merge"
    } else {
      item.action
    }
    let boost = patrolActionBoost(action)
    if boost > 0 {
      let reason = if action == "merge" {
        "merge_suggested"
      } else {
        triagePushReason(action)
      }
      sorted = insertRankedPush(sorted, {
        score: priorityBase(item.priority) + boost,
        index,
        id: item.id,
        reason,
      })
    }
    index += 1
  }
  let results : Array[PersonalTriagePushResult] = []
  for entry in sorted {
    if results.length() < maxItems {
      results.push({ id: entry.id, score: entry.score, reason: entry.reason })
    }
  }
  results
}

///|
pub fn selectPersonalPatrolAutoApply(
  items : Array[PersonalPatrolPendingItem],
  archiveMinPriority : String,
  taskMinPriority : String,
  sourceThresholds : Array[PersonalPatrolSourceThreshold],
  allowArchive : Bool,
  allowTask : Bool,
  limit : Int32,
) -> Array[String] {
  let maxItems = clampInt(limit, 1, 10)
  let mut sorted : Array[RankedPushItem] = []
  let mut index = 0
  for item in items {
    let action = if item.duplicate || item.action == "merge" {
      "merge"
    } else {
      item.action
    }
    let allowed = if action == "archive" {
      allowArchive
    } else if action == "task" {
      allowTask
    } else {
      false
    }
    let actionThreshold = if action == "archive" {
      archiveMinPriority
    } else {
      taskMinPriority
    }
    let mut threshold = priorityBase(actionThreshold)
    for sourceThreshold in sourceThresholds {
      if sourceThreshold.source == item.source {
        let candidate = priorityBase(sourceThreshold.minPriority)
        if candidate > threshold {
          threshold = candidate
        }
      }
    }
    if allowed && priorityBase(item.priority) >= threshold {
      sorted = insertRankedPush(sorted, {
        score: priorityBase(item.priority) + patrolActionBoost(action),
        index,
        id: item.id,
        reason: "",
      })
    }
    index += 1
  }
  let ids : Array[String] = []
  for entry in sorted {
    if ids.length() < maxItems {
      ids.push(entry.id)
    }
  }
  ids
}

///|
pub(all) struct PersonalPatrolThresholdRecommendation {
  minPriority : String
  currentMinPriority : String
  reasonCode : String
  confidence : Int32
}

///|
pub(all) struct PersonalPatrolSourceStat {
  source : String
  applied : Int32
  waiting : Int32
}

///|
pub(all) struct PersonalPatrolSourceRecommendation {
  source : String
  applied : Int32
  waiting : Int32
  minPriority : String
  currentMinPriority : String
  reasonCode : String
  confidence : Int32
}

///|
pub(all) struct PersonalPatrolPolicyInput {
  autoEnabled : Bool
  currentMinPriority : String
  archiveApplied : Int32
  taskApplied : Int32
  archiveWaiting : Int32
  taskWaiting : Int32
  currentAutoArchive : Bool
  currentAutoTask : Bool
  currentArchiveMinPriority : String
  currentTaskMinPriority : String
  currentSourceThresholds : Array[PersonalPatrolSourceThreshold]
  sourceStats : Array[PersonalPatrolSourceStat]
}

///|
pub(all) struct PersonalPatrolPolicyRecommendation {
  minPriority : String
  reasonCode : String
  confidence : Int32
  currentMinPriority : String
  autoArchive : Bool
  autoTask : Bool
  currentAutoArchive : Bool
  currentAutoTask : Bool
  archive : PersonalPatrolThresholdRecommendation
  task : PersonalPatrolThresholdRecommendation
  sources : Array[PersonalPatrolSourceRecommendation]
  sourceMinPriority : Array[PersonalPatrolSourceThreshold]
}

///|
fn lowerPriority(priority : String) -> String {
  match priority {
    "urgent" => "high"
    "high" => "medium"
    "medium" => "low"
    _ => "low"
  }
}

///|
fn recommendPersonalPatrolThreshold(
  applied : Int32,
  waiting : Int32,
  currentMinPriority : String,
  autoEnabled : Bool,
) -> PersonalPatrolThresholdRecommendation {
  let sample = applied + waiting
  if !autoEnabled {
    {
      minPriority: currentMinPriority,
      currentMinPriority,
      reasonCode: "policy_disabled",
      confidence: 0,
    }
  } else if sample < 3 {
    {
      minPriority: currentMinPriority,
      currentMinPriority,
      reasonCode: "insufficient_data",
      confidence: sample * 15,
    }
  } else if waiting >= 3 && (applied == 0 || waiting >= applied * 2) {
    let confidence = if waiting * 5 > 90 {
      90
    } else {
      waiting * 5
    }
    {
      minPriority: lowerPriority(currentMinPriority),
      currentMinPriority,
      reasonCode: "coverage_gap",
      confidence,
    }
  } else {
    {
      minPriority: currentMinPriority,
      currentMinPriority,
      reasonCode: "balanced",
      confidence: if sample * 10 > 85 { 85 } else { sample * 10 },
    }
  }
}

///|
fn sourceThresholdFor(
  thresholds : Array[PersonalPatrolSourceThreshold],
  source : String,
) -> String? {
  for threshold in thresholds {
    if threshold.source == source {
      return Some(threshold.minPriority)
    }
  }
  None
}

///|
fn hasSourceThreshold(
  thresholds : Array[PersonalPatrolSourceThreshold],
  source : String,
) -> Bool {
  for threshold in thresholds {
    if threshold.source == source {
      return true
    }
  }
  false
}

///|
fn appendSourceThreshold(
  thresholds : Array[PersonalPatrolSourceThreshold],
  source : String,
  minPriority : String,
) -> Unit {
  if source == "" || hasSourceThreshold(thresholds, source) {
    return ()
  }
  if thresholds.length() < 20 {
    thresholds.push({ source, minPriority })
  }
}

///|
pub fn recommendPersonalPatrolPolicy(
  input : PersonalPatrolPolicyInput,
) -> PersonalPatrolPolicyRecommendation {
  let globalDecision = recommendPersonalPatrolThreshold(
    input.archiveApplied + input.taskApplied,
    input.archiveWaiting + input.taskWaiting,
    input.currentMinPriority,
    input.autoEnabled,
  )
  let archiveDecision = recommendPersonalPatrolThreshold(
    input.archiveApplied,
    input.archiveWaiting,
    input.currentArchiveMinPriority,
    input.autoEnabled,
  )
  let taskDecision = recommendPersonalPatrolThreshold(
    input.taskApplied,
    input.taskWaiting,
    input.currentTaskMinPriority,
    input.autoEnabled,
  )
  let sourceRecommendations : Array[PersonalPatrolSourceRecommendation] = []
  let sourceMinPriority : Array[PersonalPatrolSourceThreshold] = []
  for stat in input.sourceStats {
    if sourceRecommendations.length() >= 6 {
      break
    }
    if stat.source != "" {
      let configured = sourceThresholdFor(input.currentSourceThresholds, stat.source)
      let currentMinPriority = configured.unwrap_or(input.currentMinPriority)
      let decision = recommendPersonalPatrolThreshold(
        stat.applied,
        stat.waiting,
        currentMinPriority,
        input.autoEnabled,
      )
      sourceRecommendations.push({
        source: stat.source,
        applied: stat.applied,
        waiting: stat.waiting,
        minPriority: decision.minPriority,
        currentMinPriority,
        reasonCode: decision.reasonCode,
        confidence: decision.confidence,
      })
      let shouldPersist = match configured {
        Some(_) => true
        None => decision.minPriority != currentMinPriority
      }
      if shouldPersist {
        appendSourceThreshold(sourceMinPriority, stat.source, decision.minPriority)
      }
    }
  }
  for threshold in input.currentSourceThresholds {
    appendSourceThreshold(sourceMinPriority, threshold.source, threshold.minPriority)
  }
  {
    minPriority: globalDecision.minPriority,
    reasonCode: globalDecision.reasonCode,
    confidence: globalDecision.confidence,
    currentMinPriority: input.currentMinPriority,
    autoArchive: if input.autoEnabled { true } else { false },
    autoTask: if input.autoEnabled { true } else { false },
    currentAutoArchive: input.currentAutoArchive,
    currentAutoTask: input.currentAutoTask,
    archive: archiveDecision,
    task: taskDecision,
    sources: sourceRecommendations,
    sourceMinPriority,
  }
}

///|
pub(all) struct PersonalPatrolPolicyVersionStat {
  version : Int32
  runs : Int32
  autoApplied : Int32
  manualApplied : Int32
  waiting : Int32
  failed : Int32
}

///|
pub(all) struct PersonalPatrolPolicyVersionInput {
  currentVersion : Int32
  stats : Array[PersonalPatrolPolicyVersionStat]
}

///|
pub(all) struct PersonalPatrolPolicyVersionEvaluation {
  status : String
  reasonCode : String
  confidence : Int32
  currentVersion : Int32
  baselineVersion : Int32
  currentAdoptionRate : Int32
  baselineAdoptionRate : Int32
  currentQualityScore : Int32
  baselineQualityScore : Int32
  qualityDelta : Int32
  delta : Int32
  rollbackVersion : Int32
}

///|
fn patrolPolicyAdoptionRate(applied : Int32, waiting : Int32) -> Int32 {
  let sample = applied + waiting
  if sample <= 0 {
    0
  } else {
    (applied * 100 + sample / 2) / sample
  }
}

///|
fn patrolPolicyQualityScore(stat : PersonalPatrolPolicyVersionStat) -> Int32 {
  let attempted = stat.autoApplied + stat.waiting
  if attempted <= 0 {
    0
  } else {
    let failurePenalty = (stat.failed * 100 + attempted - 1) / attempted
    let manualPenalty = (stat.manualApplied * 100 + attempted - 1) / attempted
    let score = ((stat.autoApplied * 100 + attempted / 2) / attempted) - failurePenalty * 2 - manualPenalty
    clampInt(score, 0, 100)
  }
}

///|
fn patrolPolicyVersionConfidence(
  currentSample : Int32,
  baselineSample : Int32,
) -> Int32 {
  let currentCapped = if currentSample > 10 { 10 } else { currentSample }
  let baselineCapped = if baselineSample > 10 { 10 } else { baselineSample }
  clampInt(45 + currentCapped * 3 + baselineCapped * 2, 45, 95)
}

///|
pub fn evaluatePersonalPatrolPolicyVersions(
  input : PersonalPatrolPolicyVersionInput,
) -> PersonalPatrolPolicyVersionEvaluation {
  let currentVersion = clampInt(input.currentVersion, 1, 1_000_000)
  let mut currentStat : PersonalPatrolPolicyVersionStat? = None
  let mut baselineStat : PersonalPatrolPolicyVersionStat? = None
  for raw in input.stats {
    let stat = {
      version: clampInt(raw.version, 1, 1_000_000),
      runs: clampInt(raw.runs, 0, 1_000_000),
      autoApplied: clampInt(raw.autoApplied, 0, 1_000_000),
      manualApplied: clampInt(raw.manualApplied, 0, 1_000_000),
      waiting: clampInt(raw.waiting, 0, 1_000_000),
      failed: clampInt(raw.failed, 0, 1_000_000),
    }
    if stat.version == currentVersion {
      currentStat = Some(stat)
    } else if stat.version < currentVersion &&
      stat.autoApplied + stat.waiting >= 3 {
      let takeBaseline = match baselineStat {
        Some(existing) => stat.version > existing.version
        None => true
      }
      if takeBaseline {
        baselineStat = Some(stat)
      }
    }
  }
  match currentStat {
    None =>
      {
        status: "insufficient_data",
        reasonCode: "no_current_samples",
        confidence: 0,
        currentVersion,
        baselineVersion: 0,
        currentAdoptionRate: 0,
        baselineAdoptionRate: 0,
        currentQualityScore: 0,
        baselineQualityScore: 0,
        qualityDelta: 0,
        delta: 0,
        rollbackVersion: 0,
      }
    Some(current) => {
      let currentSample = current.autoApplied + current.waiting
      let currentRate = patrolPolicyAdoptionRate(
        current.autoApplied,
        current.waiting,
      )
      if currentSample < 3 {
        let confidence = if currentSample * 10 > 30 {
          30
        } else {
          currentSample * 10
        }
        {
          status: "insufficient_data",
          reasonCode: "thin_current_samples",
          confidence,
          currentVersion,
          baselineVersion: 0,
          currentAdoptionRate: currentRate,
          baselineAdoptionRate: 0,
        currentQualityScore: 0,
        baselineQualityScore: 0,
        qualityDelta: 0,
          delta: 0,
          rollbackVersion: 0,
        }
      } else {
        match baselineStat {
          None =>
            {
              status: "insufficient_data",
              reasonCode: "no_baseline_version",
              confidence: 30,
              currentVersion,
              baselineVersion: 0,
              currentAdoptionRate: currentRate,
              baselineAdoptionRate: 0,
              currentQualityScore: 0,
              baselineQualityScore: 0,
              qualityDelta: 0,
              delta: 0,
              rollbackVersion: 0,
            }
          Some(baseline) => {
            let baselineSample = baseline.autoApplied + baseline.waiting
            let baselineRate = patrolPolicyAdoptionRate(
              baseline.autoApplied,
              baseline.waiting,
            )
            let delta = currentRate - baselineRate
            let currentQuality = patrolPolicyQualityScore(current)
            let baselineQuality = patrolPolicyQualityScore(baseline)
            let qualityDelta = currentQuality - baselineQuality
            let confidence = patrolPolicyVersionConfidence(
              currentSample,
              baselineSample,
            )
            if qualityDelta <= -15 || delta <= -20 {
              {
                status: "regressed",
                reasonCode: if delta <= -20 && qualityDelta <= -15 {
                  "quality_and_adoption_regression"
                } else if delta <= -20 {
                  "adoption_regression"
                } else {
                  "manual_correction_or_failure_spike"
                },
                confidence,
                currentVersion,
                baselineVersion: baseline.version,
                currentAdoptionRate: currentRate,
                baselineAdoptionRate: baselineRate,
                currentQualityScore: currentQuality,
                baselineQualityScore: baselineQuality,
                qualityDelta,
                delta,
                rollbackVersion: baseline.version,
              }
            } else if delta >= 15 {
              {
                status: "improving",
                reasonCode: "adoption_gain",
                confidence,
                currentVersion,
                baselineVersion: baseline.version,
                currentAdoptionRate: currentRate,
                baselineAdoptionRate: baselineRate,
                currentQualityScore: currentQuality,
                baselineQualityScore: baselineQuality,
                qualityDelta,
                delta,
                rollbackVersion: 0,
              }
            } else {
              {
                status: "stable",
                reasonCode: "performance_stable",
                confidence,
                currentVersion,
                baselineVersion: baseline.version,
                currentAdoptionRate: currentRate,
                baselineAdoptionRate: baselineRate,
                currentQualityScore: currentQuality,
                baselineQualityScore: baselineQuality,
                qualityDelta,
                delta,
                rollbackVersion: 0,
              }
            }
          }
        }
      }
    }
  }
}

///|
pub(all) struct PersonalPatrolExperimentArmStat {
  arm : String
  runs : Int32
  autoApplied : Int32
  manualApplied : Int32
  waiting : Int32
  failed : Int32
}

///|
pub(all) struct PersonalPatrolExperimentInput {
  experimentId : String
  elapsedDays : Int32
  maxDurationDays : Int32
  stats : Array[PersonalPatrolExperimentArmStat]
}

///|
pub(all) struct PersonalPatrolExperimentEvaluation {
  experimentId : String
  status : String
  decision : String
  reasonCode : String
  confidence : Int32
  elapsedDays : Int32
  maxDurationDays : Int32
  remainingDays : Int32
  expired : Bool
  controlAdoptionRate : Int32
  candidateAdoptionRate : Int32
  controlQualityScore : Int32
  candidateQualityScore : Int32
  adoptionDelta : Int32
  qualityDelta : Int32
}

///|
fn patrolExperimentQualityScore(
  autoApplied : Int32,
  manualApplied : Int32,
  waiting : Int32,
  failed : Int32,
) -> Int32 {
  let attempted = autoApplied + waiting
  if attempted <= 0 {
    0
  } else {
    let failurePenalty = (failed * 100 + attempted - 1) / attempted
    let manualPenalty = (manualApplied * 100 + attempted - 1) / attempted
    let score = ((autoApplied * 100 + attempted / 2) / attempted) - failurePenalty * 2 - manualPenalty
    clampInt(score, 0, 100)
  }
}

///|
pub fn evaluatePersonalPatrolExperiment(
  input : PersonalPatrolExperimentInput,
) -> PersonalPatrolExperimentEvaluation {
  let mut control : PersonalPatrolExperimentArmStat = {
    arm: "control",
    runs: 0,
    autoApplied: 0,
    manualApplied: 0,
    waiting: 0,
    failed: 0,
  }
  let mut candidate : PersonalPatrolExperimentArmStat = {
    arm: "candidate",
    runs: 0,
    autoApplied: 0,
    manualApplied: 0,
    waiting: 0,
    failed: 0,
  }
  let mut hasControl = false
  let mut hasCandidate = false
  for raw in input.stats {
    let stat = {
      arm: raw.arm,
      runs: clampInt(raw.runs, 0, 1_000_000),
      autoApplied: clampInt(raw.autoApplied, 0, 1_000_000),
      manualApplied: clampInt(raw.manualApplied, 0, 1_000_000),
      waiting: clampInt(raw.waiting, 0, 1_000_000),
      failed: clampInt(raw.failed, 0, 1_000_000),
    }
    if stat.arm == "control" {
      control = stat
      hasControl = true
    } else if stat.arm == "candidate" {
      candidate = stat
      hasCandidate = true
    }
  }
  let controlSample = control.autoApplied + control.waiting
  let candidateSample = candidate.autoApplied + candidate.waiting
  let minSample = if controlSample < candidateSample {
    controlSample
  } else {
    candidateSample
  }
  let mut confidence = if minSample < 4 {
    clampInt(minSample * 10, 0, 30)
  } else {
    clampInt(45 + minSample * 5, 45, 95)
  }
  let controlRate = patrolPolicyAdoptionRate(
    control.autoApplied,
    control.waiting,
  )
  let candidateRate = patrolPolicyAdoptionRate(
    candidate.autoApplied,
    candidate.waiting,
  )
  let controlQuality = patrolExperimentQualityScore(
    control.autoApplied,
    control.manualApplied,
    control.waiting,
    control.failed,
  )
  let candidateQuality = patrolExperimentQualityScore(
    candidate.autoApplied,
    candidate.manualApplied,
    candidate.waiting,
    candidate.failed,
  )
  let adoptionDelta = candidateRate - controlRate
  let qualityDelta = candidateQuality - controlQuality
  let maxDurationDays = if input.maxDurationDays <= 0 {
    21
  } else {
    clampInt(input.maxDurationDays, 1, 60)
  }
  let elapsedDays = clampInt(input.elapsedDays, 0, 3650)
  let expired = elapsedDays >= maxDurationDays
  let remainingDays = if expired {
    0
  } else {
    maxDurationDays - elapsedDays
  }
  let mut status = "stable"
  let mut decision = "keep_running"
  let mut reasonCode = "no_significant_difference"
  if !hasControl {
    status = "insufficient_data"
    reasonCode = "missing_control_arm"
    confidence = 0
  } else if !hasCandidate {
    status = "insufficient_data"
    reasonCode = "missing_candidate_arm"
    confidence = 0
  } else if controlSample < 4 {
    status = "insufficient_data"
    reasonCode = "thin_control_samples"
  } else if candidateSample < 4 {
    status = "insufficient_data"
    reasonCode = "thin_candidate_samples"
  } else if qualityDelta >= 8 && adoptionDelta >= -5 {
    status = "improving"
    decision = "adopt"
    reasonCode = "quality_gain"
  } else if adoptionDelta >= 15 && qualityDelta >= 0 {
    status = "improving"
    decision = "adopt"
    reasonCode = "adoption_gain"
  } else if qualityDelta <= -10 || (adoptionDelta <= -20 && qualityDelta < 0) {
    status = "regressed"
    decision = "discard"
    reasonCode = if qualityDelta <= -10 && adoptionDelta <= -20 {
      "quality_and_adoption_regression"
    } else if qualityDelta <= -10 {
      "quality_regression"
    } else {
      "adoption_regression"
    }
  }
  if expired && decision == "keep_running" {
    decision = "discard"
    reasonCode = "max_duration_reached"
  }
  {
    experimentId: input.experimentId,
    status,
    decision,
    reasonCode,
    confidence,
    elapsedDays,
    maxDurationDays,
    remainingDays,
    expired,
    controlAdoptionRate: controlRate,
    candidateAdoptionRate: candidateRate,
    controlQualityScore: controlQuality,
    candidateQualityScore: candidateQuality,
    adoptionDelta,
    qualityDelta,
  }
}

///|
pub(all) struct PersonalPreferenceEvidenceItem {
  id : String
  supports : Int32
  contradicts : Int32
  explicit : Bool
}

///|
pub(all) struct PersonalPreferenceEvidenceInput {
  items : Array[PersonalPreferenceEvidenceItem]
}

///|
pub(all) struct PersonalPreferenceEvidenceScore {
  id : String
  supports : Int32
  contradicts : Int32
  total : Int32
  supportRate : Int32
  confidence : Int32
  status : String
  needsClarification : Bool
}

///|
pub fn scorePersonalPreferenceEvidence(
  input : PersonalPreferenceEvidenceInput,
) -> Array[PersonalPreferenceEvidenceScore] {
  let scores : Array[PersonalPreferenceEvidenceScore] = []
  for raw in input.items {
    if scores.length() >= 64 {
      break
    }
    if raw.id.is_empty() {
      continue
    }
    let supports = clampInt(raw.supports, 0, 1_000_000)
    let contradicts = clampInt(raw.contradicts, 0, 1_000_000)
    let total = supports + contradicts
    if total <= 0 {
      scores.push({
        id: raw.id,
        supports: 0,
        contradicts: 0,
        total: 0,
        supportRate: 0,
        confidence: 0,
        status: "insufficient",
        needsClarification: false,
      })
      continue
    }
    let supportRate = (supports * 100 + total / 2) / total
    let margin = if supports >= contradicts {
      supports - contradicts
    } else {
      contradicts - supports
    }
    let agreement = (margin * 100 + total / 2) / total
    let base = if total >= 6 {
      90
    } else {
      25 + total * 12
    }
    let explicitBonus = if raw.explicit {
      8
    } else {
      0
    }
    let confidence = clampInt(
      base * (55 + agreement * 45 / 100) / 100 + explicitBonus,
      0,
      95,
    )
    let status = if total < 2 {
      "insufficient"
    } else if supportRate >= 70 {
      "positive"
    } else if supportRate <= 30 {
      "negative"
    } else {
      "mixed"
    }
    let needsClarification = total >= 2 &&
      (status == "mixed" || (raw.explicit && supportRate < 60))
    scores.push({
      id: raw.id,
      supports,
      contradicts,
      total,
      supportRate,
      confidence,
      status,
      needsClarification,
    })
  }
  scores
}

///|
pub(all) struct PersonalPreferenceReplayInput {
  policyKind : String
  policyScores : Array[Int32]
  baselineScores : Array[Int32]
  matchedDays : Int32
  mismatchDays : Int32
}

///|
pub(all) struct PersonalPreferenceReplayEvaluation {
  policyKind : String
  judgedDays : Int32
  matchedDays : Int32
  mismatchDays : Int32
  policyEstimatedRate : Int32
  baselineActualRate : Int32
  uplift : Int32
  lowerBound : Int32
  upperBound : Int32
  verdict : String
  reasonCode : String
  recommendation : String
  confidence : Int32
}

///|
fn sqrtDouble(value : Double) -> Double {
  if value <= 0.0 {
    return 0.0
  }
  let mut guess = if value >= 1.0 {
    value
  } else {
    1.0
  }
  for _ in 0..<24 {
    guess = (guess + value / guess) / 2.0
  }
  guess
}

///|
fn roundDoubleToInt(value : Double) -> Int32 {
  if value >= 0.0 {
    (value + 0.5).to_int()
  } else {
    -((-value + 0.5).to_int())
  }
}

///|
fn divRound(numerator : Int32, denominator : Int32) -> Int32 {
  if denominator <= 0 {
    0
  } else if numerator >= 0 {
    (numerator + denominator / 2) / denominator
  } else {
    -((-numerator + denominator / 2) / denominator)
  }
}

///|
pub fn evaluatePersonalPreferenceReplay(
  input : PersonalPreferenceReplayInput,
) -> PersonalPreferenceReplayEvaluation {
  let rawLength = if input.policyScores.length() < input.baselineScores.length() {
    input.policyScores.length()
  } else {
    input.baselineScores.length()
  }
  let judgedDays = if rawLength > 120 {
    120
  } else {
    rawLength
  }
  let matchedDays = clampInt(input.matchedDays, 0, judgedDays)
  let mismatchDays = clampInt(input.mismatchDays, 0, judgedDays)
  let mut sumPolicy = 0
  let mut sumBaseline = 0
  let mut sumDiff = 0
  let mut sumDiffSq = 0.0
  for index in 0..<judgedDays {
    let policy = clampInt(input.policyScores[index], 0, 100)
    let baseline = clampInt(input.baselineScores[index], 0, 100)
    let diff = policy - baseline
    sumPolicy += policy
    sumBaseline += baseline
    sumDiff += diff
    sumDiffSq += diff.to_double() * diff.to_double()
  }
  let policyEstimatedRate = divRound(sumPolicy, judgedDays)
  let baselineActualRate = divRound(sumBaseline, judgedDays)
  let uplift = divRound(sumDiff, judgedDays)
  let meanDiff = if judgedDays == 0 {
    0.0
  } else {
    sumDiff.to_double() / judgedDays.to_double()
  }
  let variance = if judgedDays > 1 {
    let centered = sumDiffSq - judgedDays.to_double() * meanDiff * meanDiff
    if centered < 0.0 {
      0.0
    } else {
      centered / (judgedDays - 1).to_double()
    }
  } else {
    0.0
  }
  let standardError = sqrtDouble(variance / judgedDays.to_double())
  let margin = roundDoubleToInt(1.96 * standardError)
  let lowerBound = uplift - margin
  let upperBound = uplift + margin
  let mut verdict = "insufficient"
  let mut reasonCode = "insufficient_samples"
  let mut recommendation = "suggest"
  let mut confidence = clampInt(30 + judgedDays * 3, 30, 50)
  if judgedDays >= 8 {
    if matchedDays < 2 || mismatchDays < 2 {
      reasonCode = "insufficient_contrast"
    } else {
      let sampleConfidence = clampInt(50 + judgedDays * 2, 50, 75)
      if lowerBound >= 3 {
        verdict = "promising"
        reasonCode = "positive_uplift"
        recommendation = "suggest"
        confidence = clampInt(
          sampleConfidence + clampInt(lowerBound, 0, 15),
          55,
          92,
        )
      } else if upperBound <= -3 {
        verdict = "not_beneficial"
        reasonCode = "negative_uplift"
        recommendation = "hold"
        confidence = clampInt(
          sampleConfidence + clampInt(-upperBound, 0, 15),
          55,
          90,
        )
      } else {
        verdict = "inconclusive"
        reasonCode = "uncertain_uplift"
        recommendation = "clarify"
        confidence = clampInt(sampleConfidence - 10, 40, 60)
      }
    }
  }
  {
    policyKind: input.policyKind,
    judgedDays,
    matchedDays,
    mismatchDays,
    policyEstimatedRate,
    baselineActualRate,
    uplift,
    lowerBound,
    upperBound,
    verdict,
    reasonCode,
    recommendation,
    confidence,
  }
}
