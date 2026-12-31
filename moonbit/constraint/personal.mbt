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
pub(all) struct PersonalPatrolCandidateStat {
  candidateId : String
  runs : Int32
  autoApplied : Int32
  manualApplied : Int32
  waiting : Int32
  failed : Int32
}

///|
pub(all) struct PersonalPatrolExperimentSelectionInput {
  experimentId : String
  elapsedDays : Int32
  maxDurationDays : Int32
  minRunsPerCandidate : Int32
  currentCandidateId : String
  control : PersonalPatrolExperimentArmStat
  candidates : Array[PersonalPatrolCandidateStat]
}

///|
pub(all) struct PersonalPatrolCandidateEvaluation {
  candidateId : String
  runs : Int32
  sample : Int32
  adoptionRate : Int32
  qualityScore : Int32
  adoptionDelta : Int32
  qualityDelta : Int32
  banditScore : Int32
  family : String
  historySource : String
  historyStatus : String
}

///|
pub(all) struct PersonalPatrolExperimentSelection {
  experimentId : String
  action : String
  status : String
  reasonCode : String
  confidence : Int32
  elapsedDays : Int32
  maxDurationDays : Int32
  remainingDays : Int32
  expired : Bool
  earlyConverged : Bool
  explorationBudgetPercent : Int32
  currentCandidateId : String
  selectedCandidateId : String
  recommendedCandidateId : String
  controlAdoptionRate : Int32
  controlQualityScore : Int32
  selectedAdoptionRate : Int32
  selectedQualityScore : Int32
  selectedAdoptionDelta : Int32
  selectedQualityDelta : Int32
  recommendedAdoptionRate : Int32
  recommendedQualityScore : Int32
  recommendedAdoptionDelta : Int32
  recommendedQualityDelta : Int32
  exploredCandidates : Int32
  totalCandidates : Int32
  calibrationFingerprints : Int32
  calibrationKnownFingerprints : Int32
  calibrationAdopted : Int32
  calibrationRejected : Int32
  calibrationEvidence : Int32
  calibrationPriorQuality : Int32
  calibrationPriorWeight : Int32
  calibrationStatus : String
  calibrationReasonCode : String
  evaluations : Array[PersonalPatrolCandidateEvaluation]
}

///|
pub(all) struct PersonalPatrolCandidateHistory {
  candidateId : String
  family : String
  fingerprint : String
  status : String
  adoptedVersion : Int32
  rejected : Bool
  sample : Int32
  qualityScore : Int32
}

///|
pub(all) struct PersonalPatrolCandidateContext {
  candidateId : String
  family : String
  fingerprint : String
}

///|
pub(all) struct PersonalPatrolBanditCalibration {
  fingerprints : Int32
  knownFingerprints : Int32
  adopted : Int32
  rejected : Int32
  evidence : Int32
  priorQuality : Int32
  priorWeight : Int32
  status : String
  reasonCode : String
}

///|
fn patrolExperimentConfidence(
  controlSample : Int32,
  candidateSample : Int32,
) -> Int32 {
  let minSample = if controlSample < candidateSample {
    controlSample
  } else {
    candidateSample
  }
  if minSample < 4 {
    clampInt(minSample * 10, 0, 30)
  } else {
    clampInt(45 + minSample * 5, 45, 95)
  }
}

///|
pub fn calibratePersonalPatrolBanditHistory(
  input : Array[PersonalPatrolCandidateHistory],
) -> PersonalPatrolBanditCalibration {
  let fingerprints : Map[String, Bool] = Map([])
  let mut knownFingerprints = 0
  let mut adopted = 0
  let mut rejected = 0
  let mut evidence = 0
  let mut qualityEvidence = 0
  let mut sampleEvidence = 0
  for raw in input {
    if fingerprints.length() >= 64 {
      break
    }
    if raw.fingerprint.is_empty() {
      continue
    }
    let isNew = match fingerprints.get(raw.fingerprint) {
      Some(_) => false
      None => {
        fingerprints[raw.fingerprint] = true
        true
      }
    }
    if isNew {
      knownFingerprints += 1
    }
    if raw.status == "adopted" {
      adopted += 1
      if raw.sample > 0 && raw.qualityScore >= 60 {
        evidence += 1
      }
    } else if raw.status == "discarded" {
      rejected += 1
    }
    if raw.sample > 0 {
      qualityEvidence += clampInt(raw.qualityScore, 0, 100) * raw.sample
      sampleEvidence += raw.sample
    }
  }
  let sample = clampInt(sampleEvidence, 0, 1_000_000)
  let priorQuality = if sample <= 0 {
    0
  } else {
    clampInt(
      (qualityEvidence + sample / 2) / sample,
      0,
      100,
    )
  }
  let priorWeight = clampInt(adopted * 25 + evidence * 20 - rejected * 10, 0, 100)
  let status = if knownFingerprints == 0 {
    "unknown"
  } else if evidence <= 0 {
    "insufficient"
  } else if adopted > rejected {
    "positive"
  } else if adopted < rejected {
    "negative"
  } else {
    "neutral"
  }
  let reasonCode = if knownFingerprints == 0 {
    "missing_history"
  } else if evidence <= 0 {
    "insufficient_positive_history"
  } else if adopted > rejected {
    "positive_adopted_history"
  } else if adopted < rejected {
    "negative_rejected_history"
  } else {
    "balanced_history"
  }
  {
    fingerprints: fingerprints.length(),
    knownFingerprints,
    adopted,
    rejected,
    evidence,
    priorQuality,
    priorWeight,
    status,
    reasonCode,
  }
}

///|
fn findPatrolCandidateIndex(
  evaluations : Array[PersonalPatrolCandidateEvaluation],
  candidateId : String,
) -> Int32 {
  if candidateId.is_empty() {
    -1
  } else {
    let mut found = -1
    let mut index = 0
    while index < evaluations.length() {
      let evaluation = evaluations[index]
      if found < 0 && evaluation.candidateId == candidateId {
        found = index
      }
      index = index + 1
    }
    found
  }
}

///|
fn emptyPatrolCandidateEvaluation() -> PersonalPatrolCandidateEvaluation {
  {
    candidateId: "",
    runs: 0,
    sample: 0,
    adoptionRate: 0,
    qualityScore: 0,
    adoptionDelta: 0,
    qualityDelta: 0,
    banditScore: 0,
    family: "",
    historySource: "none",
    historyStatus: "",
  }
}

///|
fn patrolCandidateRegressed(
  evaluation : PersonalPatrolCandidateEvaluation,
) -> Bool {
  evaluation.qualityDelta <= -10 || (evaluation.adoptionDelta <= -20 && evaluation.qualityDelta < 0)
}

///|
fn patrolCandidateStrongEarly(
  evaluation : PersonalPatrolCandidateEvaluation,
  calibrationStatus : String,
) -> Bool {
  let mut bias = 0
  if calibrationStatus == "positive" {
    bias += 1
  } else if calibrationStatus == "negative" {
    bias -= 1
  }
  if evaluation.historyStatus == "adopted" {
    bias += 1
  } else if evaluation.historyStatus == "discarded" || evaluation.historyStatus == "rejected" {
    bias -= 1
  }
  let minQualityDelta = if bias > 0 {
    14
  } else if bias < 0 {
    24
  } else {
    18
  }
  let minAdoptionDelta = if bias > 0 {
    20
  } else if bias < 0 {
    32
  } else {
    25
  }
  let minSample = if bias < 0 {
    6
  } else {
    4
  }
  let minRuns = if bias < 0 {
    3
  } else {
    2
  }
  evaluation.sample >= minSample && evaluation.runs >= minRuns && ((evaluation.qualityDelta >= minQualityDelta && evaluation.adoptionDelta >= -5 && evaluation.qualityScore >= 60) || (evaluation.adoptionDelta >= minAdoptionDelta && evaluation.qualityDelta >= 0 && evaluation.adoptionRate >= 70))
}

///|
fn patrolCandidateCurrentRegressed(
  evaluation : PersonalPatrolCandidateEvaluation,
) -> Bool {
  evaluation.sample >= 4 && evaluation.runs >= 2 && (evaluation.qualityDelta <= -15 || (evaluation.adoptionDelta <= -25 && evaluation.qualityDelta < 0))
}

///|
fn patrolCandidateHistoryFor(
  history : Array[PersonalPatrolCandidateHistory],
  candidateId : String,
) -> PersonalPatrolCandidateHistory {
  let mut selected = emptyPatrolCandidateHistory()
  if candidateId.is_empty() {
    return selected
  }
  for raw in history {
    if raw.candidateId == candidateId && selected.candidateId.is_empty() {
      selected = raw
    }
  }
  selected
}

///|
fn emptyPatrolCandidateHistory() -> PersonalPatrolCandidateHistory {
  {
    candidateId: "",
    family: "",
    fingerprint: "",
    status: "",
    adoptedVersion: 0,
    rejected: false,
    sample: 0,
    qualityScore: 0,
  }
}

///|
fn patrolCandidateContextFor(
  contexts : Array[PersonalPatrolCandidateContext],
  candidateId : String,
) -> PersonalPatrolCandidateContext {
  for context in contexts {
    if context.candidateId == candidateId {
      return context
    }
  }
  { candidateId: "", family: "", fingerprint: "" }
}

///|
fn patrolCandidateHistoryByFingerprint(
  history : Array[PersonalPatrolCandidateHistory],
  fingerprint : String,
) -> PersonalPatrolCandidateHistory {
  let mut selected = emptyPatrolCandidateHistory()
  if fingerprint.is_empty() {
    return selected
  }
  for raw in history {
    if raw.fingerprint == fingerprint && selected.fingerprint.is_empty() {
      selected = raw
    }
  }
  selected
}

///|
pub fn aggregatePatrolFamilyHistory(
  history : Array[PersonalPatrolCandidateHistory],
  family : String,
) -> PersonalPatrolCandidateHistory {
  if family.is_empty() {
    return emptyPatrolCandidateHistory()
  }
  let mut adoptedCount = 0
  let mut rejectedCount = 0
  let mut sample = 0
  let mut qualityWeighted = 0
  let mut qualitySample = 0
  for raw in history {
    if raw.family != family {
      continue
    }
    if raw.status == "adopted" {
      adoptedCount += 1
      let rawSample = clampInt(raw.sample, 0, 1_000_000)
      sample += rawSample
      if rawSample > 0 {
        qualityWeighted += clampInt(raw.qualityScore, 0, 100) * rawSample
        qualitySample += rawSample
      }
    } else if raw.rejected || raw.status == "discarded" {
      rejectedCount += 1
    }
  }
  if adoptedCount == 0 && rejectedCount == 0 {
    return emptyPatrolCandidateHistory()
  }
  let qualityScore = if qualitySample > 0 {
    clampInt((qualityWeighted + qualitySample / 2) / qualitySample, 0, 100)
  } else {
    0
  }
  {
    candidateId: "",
    family,
    fingerprint: "",
    status: if adoptedCount > rejectedCount {
      "adopted"
    } else if rejectedCount > adoptedCount {
      "discarded"
    } else {
      "mixed"
    },
    adoptedVersion: 0,
    rejected: rejectedCount > adoptedCount,
    sample: clampInt(sample, 0, 1_000_000),
    qualityScore,
  }
}

///|
fn patrolCandidatePriorMatches(
  history : PersonalPatrolCandidateHistory,
) -> Bool {
  !history.status.is_empty()
}

///|
pub fn patrolCandidateHistoryWithPrior(
  history : Array[PersonalPatrolCandidateHistory],
  contexts : Array[PersonalPatrolCandidateContext],
  candidateId : String,
) -> (PersonalPatrolCandidateHistory, String) {
  let context = patrolCandidateContextFor(contexts, candidateId)
  if !context.fingerprint.is_empty() {
    let byFingerprint = patrolCandidateHistoryByFingerprint(
      history,
      context.fingerprint,
    )
    if patrolCandidatePriorMatches(byFingerprint) {
      return (byFingerprint, "fingerprint")
    }
  }
  if !context.family.is_empty() {
    let byFamily = aggregatePatrolFamilyHistory(history, context.family)
    if patrolCandidatePriorMatches(byFamily) {
      return (byFamily, "family")
    }
  }
  let byCandidate = patrolCandidateHistoryFor(history, candidateId)
  if !byCandidate.candidateId.is_empty() {
    return (byCandidate, "candidate")
  }
  (emptyPatrolCandidateHistory(), "none")
}

///|
pub fn selectPersonalPatrolExperimentCandidate(
  input : PersonalPatrolExperimentSelectionInput,
) -> PersonalPatrolExperimentSelection {
  selectPersonalPatrolExperimentCandidateWithBudget(input, [], 100)
}

///|
pub fn selectPersonalPatrolExperimentCandidateWithHistory(
  input : PersonalPatrolExperimentSelectionInput,
  history : Array[PersonalPatrolCandidateHistory],
) -> PersonalPatrolExperimentSelection {
  selectPersonalPatrolExperimentCandidateWithBudget(input, history, 100)
}

///|
pub fn selectPersonalPatrolExperimentCandidateWithBudget(
  input : PersonalPatrolExperimentSelectionInput,
  history : Array[PersonalPatrolCandidateHistory],
  explorationBudgetPercent : Int32,
) -> PersonalPatrolExperimentSelection {
  selectPersonalPatrolExperimentCandidateWithContexts(
    input,
    history,
    explorationBudgetPercent,
    [],
  )
}

///|
pub fn selectPersonalPatrolExperimentCandidateWithContexts(
  input : PersonalPatrolExperimentSelectionInput,
  history : Array[PersonalPatrolCandidateHistory],
  explorationBudgetPercent : Int32,
  contexts : Array[PersonalPatrolCandidateContext],
) -> PersonalPatrolExperimentSelection {
  let budgetPercent = clampInt(explorationBudgetPercent, 50, 150)
  let calibration = calibratePersonalPatrolBanditHistory(history)
  let controlAuto = clampInt(input.control.autoApplied, 0, 1_000_000)
  let controlManual = clampInt(input.control.manualApplied, 0, 1_000_000)
  let controlWaiting = clampInt(input.control.waiting, 0, 1_000_000)
  let controlFailed = clampInt(input.control.failed, 0, 1_000_000)
  let controlSample = controlAuto + controlWaiting
  let controlRate = patrolPolicyAdoptionRate(controlAuto, controlWaiting)
  let controlQuality = patrolExperimentQualityScore(
    controlAuto,
    controlManual,
    controlWaiting,
    controlFailed,
  )
  let evaluations : Array[PersonalPatrolCandidateEvaluation] = []
  for raw in input.candidates {
    if evaluations.length() < 4 && !raw.candidateId.is_empty() && findPatrolCandidateIndex(evaluations, raw.candidateId) < 0 {
      let context = patrolCandidateContextFor(contexts, raw.candidateId)
      let (candidateHistory, historySource) = patrolCandidateHistoryWithPrior(
        history,
        contexts,
        raw.candidateId,
      )
      let candidateFamily = if !context.family.is_empty() {
        context.family
      } else {
        candidateHistory.family
      }
      let runs = clampInt(raw.runs, 0, 1_000_000)
      let autoApplied = clampInt(raw.autoApplied, 0, 1_000_000)
      let manualApplied = clampInt(raw.manualApplied, 0, 1_000_000)
      let waiting = clampInt(raw.waiting, 0, 1_000_000)
      let failed = clampInt(raw.failed, 0, 1_000_000)
      let sample = autoApplied + waiting
      let adoptionRate = patrolPolicyAdoptionRate(autoApplied, waiting)
      let qualityScore = patrolExperimentQualityScore(
        autoApplied,
        manualApplied,
        waiting,
        failed,
      )
      let adoptionDelta = adoptionRate - controlRate
      let evidence = runs + sample
      let historySample = clampInt(candidateHistory.sample, 0, 1_000_000)
      let historyWeight = clampInt(
        historySample * calibration.priorWeight / 100,
        0,
        1_000_000,
      )
      let blendedQuality = if historyWeight > 0 {
        clampInt(
          (qualityScore * sample + candidateHistory.qualityScore * historyWeight) / (sample + historyWeight),
          0,
          100,
        )
      } else {
        qualityScore
      }
      let historyAdjustedDelta = blendedQuality - controlQuality
      let rawExplorationBonus = if candidateHistory.status == "adopted" && candidateHistory.sample >= 4 && candidateHistory.qualityScore >= 60 {
        800 / (evidence + 2)
      } else if candidateHistory.rejected {
        1200 / (evidence + 2)
      } else {
        4000 / (evidence + 2)
      }
      let explorationBonus = rawExplorationBonus * budgetPercent / 100
      evaluations.push({
        candidateId: raw.candidateId,
        runs,
        sample,
        adoptionRate,
        qualityScore,
        adoptionDelta,
        qualityDelta: historyAdjustedDelta,
        banditScore: historyAdjustedDelta * 100 + adoptionDelta * 25 + explorationBonus,
        family: candidateFamily,
        historySource,
        historyStatus: candidateHistory.status,
      })
    }
  }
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
  let minRuns = clampInt(input.minRunsPerCandidate, 1, 12)
  let mut explored = 0
  let mut maxSample = 0
  let mut allRegressed = evaluations.length() > 0
  for evaluation in evaluations {
    if evaluation.sample >= 4 && evaluation.runs >= minRuns {
      explored += 1
    }
    if evaluation.sample > maxSample {
      maxSample = evaluation.sample
    }
    if !patrolCandidateRegressed(evaluation) {
      allRegressed = false
    }
  }
  let currentIndex = findPatrolCandidateIndex(
    evaluations,
    input.currentCandidateId,
  )
  let mut action = "keep_running"
  let mut status = "stable"
  let mut reasonCode = "bandit_explore"
  let mut earlyConverged = false
  let mut selectedCandidateId = ""
  let mut recommendedCandidateId = ""
  if evaluations.length() == 0 {
    action = "stop"
    status = "insufficient_data"
    reasonCode = "missing_candidates"
  } else if controlSample < 4 {
    if expired {
      action = "stop"
      status = "insufficient_data"
      reasonCode = "max_duration_reached"
    } else {
      action = "continue"
      status = "insufficient_data"
      reasonCode = "thin_control_samples"
      let mut selectedIndex = 0
      let mut selectedRuns = 1_000_001
      let mut selectedSample = 1_000_001
      let mut index = 0
      while index < evaluations.length() {
        let evaluation = evaluations[index]
        if evaluation.runs < selectedRuns || (evaluation.runs == selectedRuns && evaluation.sample < selectedSample) {
          selectedIndex = index
          selectedRuns = evaluation.runs
          selectedSample = evaluation.sample
        }
        index = index + 1
      }
      selectedCandidateId = evaluations[selectedIndex].candidateId
    }
  } else if explored < evaluations.length() {
    let mut strongEarlyIndex = -1
    let mut strongEarlyQuality = -1_000_000
    let mut strongEarlyAdoption = -1_000_000
    let mut index = 0
    while index < evaluations.length() {
      let evaluation = evaluations[index]
      if patrolCandidateStrongEarly(evaluation, calibration.status) && (evaluation.qualityDelta > strongEarlyQuality || (evaluation.qualityDelta == strongEarlyQuality && evaluation.adoptionDelta > strongEarlyAdoption)) {
        strongEarlyIndex = index
        strongEarlyQuality = evaluation.qualityDelta
        strongEarlyAdoption = evaluation.adoptionDelta
      }
      index = index + 1
    }
    if strongEarlyIndex >= 0 {
      let winner = evaluations[strongEarlyIndex]
      action = "promote"
      status = "improving"
      reasonCode = "early_convergence"
      earlyConverged = true
      selectedCandidateId = winner.candidateId
      recommendedCandidateId = winner.candidateId
    } else if expired {
      action = "stop"
      reasonCode = "max_duration_reached"
    } else {
      let currentRegressed = if currentIndex >= 0 {
        patrolCandidateCurrentRegressed(evaluations[currentIndex])
      } else {
        false
      }
      if currentRegressed {
        let mut alternativeIndex = -1
        let mut alternativeRuns = 1_000_001
        let mut alternativeSample = 1_000_001
        let mut index = 0
        while index < evaluations.length() {
          let evaluation = evaluations[index]
          if index != currentIndex && (evaluation.runs < minRuns || evaluation.sample < 4) {
            if evaluation.runs < alternativeRuns || (evaluation.runs == alternativeRuns && evaluation.sample < alternativeSample) {
              alternativeIndex = index
              alternativeRuns = evaluation.runs
              alternativeSample = evaluation.sample
            }
          }
          index = index + 1
        }
        if alternativeIndex < 0 {
          let mut bestScore = -1_000_000_000
          let mut candidateIndex = 0
          while candidateIndex < evaluations.length() {
            let evaluation = evaluations[candidateIndex]
            if candidateIndex != currentIndex && evaluation.banditScore > bestScore {
              alternativeIndex = candidateIndex
              bestScore = evaluation.banditScore
            }
            candidateIndex = candidateIndex + 1
          }
        }
        if alternativeIndex >= 0 {
          action = "switch"
          reasonCode = "current_candidate_regressed_switch"
          selectedCandidateId = evaluations[alternativeIndex].candidateId
        }
      } else {
        let mut selectedIndex = 0
        let mut selectedRuns = 1_000_001
        let mut selectedSample = 1_000_001
        let mut index = 0
        while index < evaluations.length() {
          let evaluation = evaluations[index]
          if evaluation.runs < minRuns || evaluation.sample < 4 {
            if evaluation.runs < selectedRuns || (evaluation.runs == selectedRuns && evaluation.sample < selectedSample) {
              selectedIndex = index
              selectedRuns = evaluation.runs
              selectedSample = evaluation.sample
            }
          }
          index = index + 1
        }
        action = "continue"
        status = "insufficient_data"
        reasonCode = "candidate_exploration"
        selectedCandidateId = evaluations[selectedIndex].candidateId
      }
    }
  } else {
    let mut adoptIndex = -1
    let mut adoptQuality = -1_000_000
    let mut adoptAdoption = -1_000_000
    let mut index = 0
    while index < evaluations.length() {
      let evaluation = evaluations[index]
      let qualifies = (evaluation.qualityDelta >= 8 && evaluation.adoptionDelta >= -5) || (evaluation.adoptionDelta >= 15 && evaluation.qualityDelta >= 0)
      if qualifies && (evaluation.qualityDelta > adoptQuality || (evaluation.qualityDelta == adoptQuality && evaluation.adoptionDelta > adoptAdoption)) {
        adoptIndex = index
        adoptQuality = evaluation.qualityDelta
        adoptAdoption = evaluation.adoptionDelta
      }
      index = index + 1
    }
    if adoptIndex >= 0 {
      let winner = evaluations[adoptIndex]
      action = "promote"
      status = "improving"
      reasonCode = if winner.qualityDelta >= 8 && winner.adoptionDelta >= -5 {
        "quality_gain"
      } else {
        "adoption_gain"
      }
      selectedCandidateId = winner.candidateId
      recommendedCandidateId = winner.candidateId
    } else if allRegressed {
      action = "stop"
      status = "regressed"
      reasonCode = "all_candidates_regressed"
    } else if expired {
      action = "stop"
      reasonCode = "max_duration_reached"
    } else {
      let mut bestIndex = 0
      let mut bestScore = evaluations[0].banditScore
      let mut index = 0
      while index < evaluations.length() {
        let evaluation = evaluations[index]
        if evaluation.banditScore > bestScore || (evaluation.banditScore == bestScore && evaluation.candidateId == input.currentCandidateId) {
          bestIndex = index
          bestScore = evaluation.banditScore
        }
        index = index + 1
      }
      let best = evaluations[bestIndex]
      selectedCandidateId = best.candidateId
      let currentRegressed = if currentIndex >= 0 {
        patrolCandidateCurrentRegressed(evaluations[currentIndex])
      } else {
        false
      }
      if currentRegressed && currentIndex != bestIndex {
        action = "switch"
        reasonCode = "current_candidate_regressed_switch"
      } else if !input.currentCandidateId.is_empty() && input.currentCandidateId != best.candidateId {
        action = "switch"
        reasonCode = "bandit_switch"
      } else {
        action = "continue"
        reasonCode = "bandit_explore"
      }
    }
  }
  let selectedIndex = findPatrolCandidateIndex(evaluations, selectedCandidateId)
  let recommendedIndex = findPatrolCandidateIndex(
    evaluations,
    recommendedCandidateId,
  )
  let mut focusIndex = selectedIndex
  if recommendedIndex >= 0 {
    focusIndex = recommendedIndex
  }
  if focusIndex < 0 && evaluations.length() > 0 {
    focusIndex = 0
    let mut focusScore = evaluations[0].banditScore
    let mut focusSample = evaluations[0].sample
    let mut index = 0
    while index < evaluations.length() {
      let evaluation = evaluations[index]
      if evaluation.banditScore > focusScore || (evaluation.banditScore == focusScore && evaluation.sample > focusSample) {
        focusIndex = index
        focusScore = evaluation.banditScore
        focusSample = evaluation.sample
      }
      index = index + 1
    }
  }
  let focus = if focusIndex >= 0 {
    evaluations[focusIndex]
  } else {
    emptyPatrolCandidateEvaluation()
  }
  let selected = if selectedIndex >= 0 {
    evaluations[selectedIndex]
  } else {
    focus
  }
  let recommended = if recommendedIndex >= 0 {
    evaluations[recommendedIndex]
  } else {
    emptyPatrolCandidateEvaluation()
  }
  let confidence = if evaluations.length() == 0 {
    0
  } else if action == "stop" {
    patrolExperimentConfidence(controlSample, maxSample)
  } else {
    patrolExperimentConfidence(controlSample, focus.sample)
  }
  let calibratedConfidence = clampInt(
    confidence + calibration.priorWeight / 4,
    0,
    95,
  )
  {
    experimentId: input.experimentId,
    action,
    status,
    reasonCode,
    confidence: calibratedConfidence,
    elapsedDays,
    maxDurationDays,
    remainingDays,
    expired,
    earlyConverged,
    explorationBudgetPercent: budgetPercent,
    currentCandidateId: input.currentCandidateId,
    selectedCandidateId,
    recommendedCandidateId,
    controlAdoptionRate: controlRate,
    controlQualityScore: controlQuality,
    selectedAdoptionRate: selected.adoptionRate,
    selectedQualityScore: selected.qualityScore,
    selectedAdoptionDelta: selected.adoptionDelta,
    selectedQualityDelta: selected.qualityDelta,
    recommendedAdoptionRate: recommended.adoptionRate,
    recommendedQualityScore: recommended.qualityScore,
    recommendedAdoptionDelta: recommended.adoptionDelta,
    recommendedQualityDelta: recommended.qualityDelta,
    exploredCandidates: explored,
    totalCandidates: evaluations.length(),
    calibrationFingerprints: calibration.fingerprints,
    calibrationKnownFingerprints: calibration.knownFingerprints,
    calibrationAdopted: calibration.adopted,
    calibrationRejected: calibration.rejected,
    calibrationEvidence: calibration.evidence,
    calibrationPriorQuality: calibration.priorQuality,
    calibrationPriorWeight: calibration.priorWeight,
    calibrationStatus: calibration.status,
    calibrationReasonCode: calibration.reasonCode,
    evaluations,
  }
}

///|
pub(all) struct PersonalExplorationBudgetInput {
  preferenceHold : Int32
  preferencePromising : Int32
  preferenceClarify : Int32
  goalSuppressed : Int32
  goalPromising : Int32
  goalConfirm : Int32
}

///|
pub(all) struct PersonalExplorationBudgetDecision {
  percent : Int32
  status : String
  reasonCode : String
  negativeSignals : Int32
  positiveSignals : Int32
  uncertainSignals : Int32
}

///|
pub fn derivePersonalExplorationBudget(
  input : PersonalExplorationBudgetInput,
) -> PersonalExplorationBudgetDecision {
  let preferenceHold = clampInt(input.preferenceHold, 0, 100)
  let preferencePromising = clampInt(input.preferencePromising, 0, 100)
  let preferenceClarify = clampInt(input.preferenceClarify, 0, 100)
  let goalSuppressed = clampInt(input.goalSuppressed, 0, 100)
  let goalPromising = clampInt(input.goalPromising, 0, 100)
  let goalConfirm = clampInt(input.goalConfirm, 0, 100)
  let negativeSignals = preferenceHold + goalSuppressed
  let positiveSignals = preferencePromising + goalPromising
  let uncertainSignals = preferenceClarify + goalConfirm
  let mut percent = 100
  let mut status = "neutral"
  let mut reasonCode = "replay_insufficient"
  if negativeSignals >= 2 {
    percent = 60
    status = "cautious"
    reasonCode = "replay_negative_strong"
  } else if negativeSignals == 1 && positiveSignals == 0 {
    percent = 75
    status = "cautious"
    reasonCode = "replay_negative"
  } else if negativeSignals >= 1 && positiveSignals >= 1 {
    percent = 95
    status = "neutral"
    reasonCode = "replay_mixed"
  } else if positiveSignals >= 2 {
    percent = 130
    status = "exploratory"
    reasonCode = "replay_positive_strong"
  } else if positiveSignals == 1 {
    percent = 115
    status = "exploratory"
    reasonCode = "replay_positive"
  } else if uncertainSignals > 0 {
    percent = 100
    status = "neutral"
    reasonCode = "replay_uncertain"
  }
  {
    percent,
    status,
    reasonCode,
    negativeSignals,
    positiveSignals,
    uncertainSignals,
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

///|
pub(all) struct PersonalGoalAdvanceGateInput {
  goalId : String
  replayVerdict : String
  replayConfidence : Int32
  recentFailureStreak : Int32
  judgedAttempts : Int32
  failedAttempts : Int32
  successRate : Int32
}

///|
pub(all) struct PersonalGoalAdvanceGateDecision {
  goalId : String
  gate : String
  reasonCode : String
  confidence : Int32
  suppressed : Bool
}

///|
pub fn selectPersonalGoalAdvanceGate(
  input : PersonalGoalAdvanceGateInput,
) -> PersonalGoalAdvanceGateDecision {
  let goalId = input.goalId
  let streak = clampInt(input.recentFailureStreak, 0, 100)
  let confidence = clampInt(input.replayConfidence, 0, 100)
  let successRate = clampInt(input.successRate, 0, 100)
  let judgedAttempts = clampInt(input.judgedAttempts, 0, 500)
  if streak >= 3 {
    return {
      goalId,
      gate: "block",
      reasonCode: "failure_streak",
      confidence: clampInt(60 + streak * 8, 60, 92),
      suppressed: true,
    }
  }
  if input.replayVerdict == "not_beneficial" && confidence >= 60 {
    return {
      goalId,
      gate: "block",
      reasonCode: "replay_hold",
      confidence,
      suppressed: true,
    }
  }
  if input.replayVerdict == "not_beneficial" {
    return {
      goalId,
      gate: "confirm",
      reasonCode: "replay_hold_low_confidence",
      confidence: clampInt(confidence, 30, 90),
      suppressed: false,
    }
  }
  if input.replayVerdict == "inconclusive" {
    return {
      goalId,
      gate: "confirm",
      reasonCode: "replay_uncertain",
      confidence: clampInt(confidence, 30, 70),
      suppressed: false,
    }
  }
  if input.replayVerdict == "insufficient" && streak >= 2 {
    return {
      goalId,
      gate: "confirm",
      reasonCode: "weak_history",
      confidence: clampInt(45 + streak * 8, 45, 80),
      suppressed: false,
    }
  }
  if input.replayVerdict == "insufficient" && judgedAttempts == 0 && successRate < 40 {
    return {
      goalId,
      gate: "confirm",
      reasonCode: "weak_history",
      confidence: clampInt(40 + clampInt(input.failedAttempts, 0, 10) * 5, 40, 70),
      suppressed: false,
    }
  }
  {
    goalId,
    gate: "allow",
    reasonCode: "evidence_ok",
    confidence: clampInt(confidence, 30, 90),
    suppressed: false,
  }
}

///|
pub(all) struct PersonalReminderCadenceGateInput {
  replayVerdict : String
  replayConfidence : Int32
  judgedDays : Int32
  matchedDays : Int32
  mismatchDays : Int32
  requestedCadenceWeeks : Int32
  lowFrequencyNote : Bool
}

///|
pub(all) struct PersonalReminderCadenceGateDecision {
  cadenceWeeks : Int32
  gate : String
  reasonCode : String
  confidence : Int32
  reduced : Bool
}

///|
pub fn selectPersonalReminderCadenceGate(
  input : PersonalReminderCadenceGateInput,
) -> PersonalReminderCadenceGateDecision {
  let requested = clampInt(input.requestedCadenceWeeks, 1, 2)
  let confidence = clampInt(input.replayConfidence, 0, 100)
  let judged = clampInt(input.judgedDays, 0, 1_000)
  let matched = clampInt(input.matchedDays, 0, judged)
  let mismatch = clampInt(input.mismatchDays, 0, judged)
  if requested <= 1 {
    return {
      cadenceWeeks: 1,
      gate: "allow",
      reasonCode: "keep_weekly",
      confidence: 100,
      reduced: false,
    }
  }
  if input.lowFrequencyNote {
    return {
      cadenceWeeks: 2,
      gate: "allow",
      reasonCode: "explicit_low_frequency_request",
      confidence: 100,
      reduced: true,
    }
  }
  if input.replayVerdict == "not_beneficial" && confidence >= 60 {
    return {
      cadenceWeeks: 1,
      gate: "block",
      reasonCode: "replay_hold",
      confidence,
      reduced: false,
    }
  }
  if input.replayVerdict == "not_beneficial" {
    return {
      cadenceWeeks: 1,
      gate: "confirm",
      reasonCode: "replay_hold_low_confidence",
      confidence: clampInt(confidence, 30, 90),
      reduced: false,
    }
  }
  if input.replayVerdict == "promising" {
    return {
      cadenceWeeks: 2,
      gate: "allow",
      reasonCode: "replay_support",
      confidence,
      reduced: true,
    }
  }
  if judged < 8 || matched < 2 || mismatch < 2 {
    return {
      cadenceWeeks: 2,
      gate: "allow",
      reasonCode: "replay_insufficient",
      confidence,
      reduced: true,
    }
  }
  {
    cadenceWeeks: 2,
    gate: "allow",
    reasonCode: "replay_inconclusive",
    confidence,
    reduced: true,
  }
}
