///|
pub(all) struct WorkflowEdge {
  from : String
  to : String
}

///|
pub(all) struct WorkflowPlanResult {
  valid : Bool
  error : String?
  layers : Array[Array[String]]
  flatOrder : Array[String]
}

///|
pub(all) struct HarnessEvaluationResult {
  category : String
  feedback : String
  risk : String
  stage : String
  evidenceArtifact : String
  evidenceEvent : String
}

///|
fn indexOfNode(nodeIds : Array[String], target : String) -> Int32? {
  for index in 0..<nodeIds.length() {
    if nodeIds[index] == target {
      return Some(index)
    }
  }
  None
}

///|
pub fn planWorkflowLayers(
  nodeIds : Array[String],
  edges : Array[WorkflowEdge],
) -> WorkflowPlanResult {
  if nodeIds.is_empty() {
    return {
      valid: false,
      error: Some("工作流缺少节点"),
      layers: [],
      flatOrder: [],
    }
  }

  let count = nodeIds.length()
  let inDegree : Array[Int32] = Array::make(count, 0)
  let adj : Array[Array[Int32]] = []
  for _ in 0..<count {
    adj.push([])
  }

  for edge in edges {
    let fromIdx = indexOfNode(nodeIds, edge.from)
    let toIdx = indexOfNode(nodeIds, edge.to)
    match (fromIdx, toIdx) {
      (Some(fIdx), Some(tIdx)) => {
        adj[fIdx].push(tIdx)
        inDegree[tIdx] = inDegree[tIdx] + 1
      }
      _ =>
        return {
          valid: false,
          error: Some("工作流包含不存在的节点引用"),
          layers: [],
          flatOrder: [],
        }
    }
  }

  let mut currentLayerIndices : Array[Int32] = []
  for index in 0..<count {
    if inDegree[index] == 0 {
      currentLayerIndices.push(index)
    }
  }

  let layers : Array[Array[String]] = []
  let flatOrder : Array[String] = []
  let mut visited = 0

  while !currentLayerIndices.is_empty() {
    let layerIds : Array[String] = []
    let nextLayerIndices : Array[Int32] = []
    for nodeIdx in currentLayerIndices {
      let nodeId = nodeIds[nodeIdx]
      layerIds.push(nodeId)
      flatOrder.push(nodeId)
      visited += 1
      for neighborIdx in adj[nodeIdx] {
        inDegree[neighborIdx] = inDegree[neighborIdx] - 1
        if inDegree[neighborIdx] == 0 {
          nextLayerIndices.push(neighborIdx)
        }
      }
    }
    layers.push(layerIds)
    currentLayerIndices = nextLayerIndices
  }

  if visited != count {
    return {
      valid: false,
      error: Some("工作流存在环形依赖"),
      layers: [],
      flatOrder: [],
    }
  }

  { valid: true, error: None, layers, flatOrder, }
}

///|
pub fn classifyTrajectoryCategory(
  userInput : String,
  reply : String,
  toolNames : Array[String],
) -> String {
  let combined = userInput + " " + reply + " " + toolNames.join(" ")
  if containsAnyCaseInsensitive(combined, [
      "code review", "pull request", "审查", "走查", "代码质量", "diff",
    ]) {
    return "code_review"
  }
  if containsAnyCaseInsensitive(combined, [
      "报错", "错误", "修复", "排查", "异常", "bug", "error", "fix", "debug",
      "500", "crash", "stack",
    ]) {
    return "debugging"
  }
  if containsAnyCaseInsensitive(combined, [
      "接口", "架构", "设计", "路由", "schema", "api", "endpoint", "graphql",
      "rest", "contract", "数据库",
    ]) {
    return "api_design"
  }
  if containsAnyCaseInsensitive(combined, [
      "调研", "搜索", "对比", "趋势", "文献", "research", "search", "benchmark",
      "web_search", "fetch",
    ]) {
    return "research"
  }
  if containsAnyCaseInsensitive(combined, [
      "文档", "润色", "总结", "报告", "文案", "readme", "writing", "draft",
      "summary", "article",
    ]) {
    return "writing"
  }
  "general"
}

///|
fn isHighRiskToolName(name : String) -> Bool {
  containsAnyCaseInsensitive(name, [
    "shell", "exec", "delete", "remove", "drop", "truncate", "write_file", "deploy",
    "sudo", "admin",
  ])
}

///|
pub fn evaluateHarnessTrajectory(
  userInput : String,
  reply : String,
  toolResults : Array[ToolExecutionSummary],
  verificationScore : Double,
  verificationValid : Bool,
) -> HarnessEvaluationResult {
  let toolNames : Array[String] = []
  let mut failedTools = 0
  let mut succeededTools = 0
  let mut highRiskToolUsed = false
  for item in toolResults {
    toolNames.push(item.name)
    if item.success {
      succeededTools += 1
    } else {
      failedTools += 1
    }
    if isHighRiskToolName(item.name) {
      highRiskToolUsed = true
    }
  }

  let category = classifyTrajectoryCategory(userInput, reply, toolNames)
  let feedback = if !verificationValid ||
    verificationScore < 0.6 ||
    failedTools > succeededTools {
    "negative"
  } else if verificationValid &&
    verificationScore >= 0.85 &&
    failedTools == 0 &&
    normalize(reply).length() >= 20 {
    "positive"
  } else {
    ""
  }

  let risk = if highRiskToolUsed ||
    containsAnyCaseInsensitive(userInput, [
      "生产", "删除", "数据库", "迁移", "安全", "权限", "production",
      "migration", "security",
    ]) {
    "high"
  } else if category == "debugging" ||
    category == "api_design" ||
    category == "code_review" ||
    !toolResults.is_empty() {
    "standard"
  } else {
    "low"
  }

  let hasCodeBlock = reply.contains("```")
  let stage = if verificationValid &&
    verificationScore >= 0.85 &&
    failedTools == 0 &&
    (succeededTools > 0 || hasCodeBlock || normalize(reply).length() >= 40) {
    "complete"
  } else if succeededTools > 0 || hasCodeBlock {
    "verification"
  } else if category == "api_design" {
    "design"
  } else {
    "implementation"
  }

  let evidenceArtifact = if hasCodeBlock {
    "workspace:code-artifact:" + category
  } else if succeededTools > 0 {
    "tool-output:" + toolNames[0]
  } else {
    "reply:" + category
  }

  let evidenceEvent = if succeededTools > 0 {
    "tool-verified:" + succeededTools.to_string() + "-ok"
  } else if verificationValid {
    "verifier-passed:score-" + (verificationScore * 100.0).to_int().to_string()
  } else {
    "verifier-flagged"
  }

  { category, feedback, risk, stage, evidenceArtifact, evidenceEvent, }
}
