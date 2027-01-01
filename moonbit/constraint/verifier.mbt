///|
pub(all) struct ToolExecutionSummary {
  name : String
  success : Bool
  output : String
}

///|
pub(all) struct ReplyVerificationResult {
  valid : Bool
  severity : String
  issues : Array[String]
  score : Double
}

///|
pub(all) struct LoopRoundSummary {
  signature : String
  tools : Array[String]
  outputLengths : Array[Int32]
}

///|
fn containsCaseInsensitive(haystack : String, needle : String) -> Bool {
  haystack.to_lower().contains(needle.to_lower())
}

///|
fn hasRepeatedLines(reply : String) -> Bool {
  let lines : Array[String] = []
  let current = StringBuilder()
  for char in reply {
    if char == '\n' || char == '\r' {
      let trimmed = normalize(current.to_string())
      if trimmed.length() > 10 {
        let key = if trimmed.length() > 50 {
          trimmed[:50].to_owned()
        } else {
          trimmed
        }
        lines.push(key)
      }
      current.reset()
    } else {
      current.write_char(char)
    }
  }
  let tail = normalize(current.to_string())
  if tail.length() > 10 {
    let key = if tail.length() > 50 { tail[:50].to_owned() } else { tail }
    lines.push(key)
  }
  for index in 0..<lines.length() {
    let target = lines[index]
    let mut count = 1
    let mut cursor = index + 1
    while cursor < lines.length() {
      if lines[cursor] == target {
        count += 1
        if count >= 3 {
          return true
        }
      }
      cursor += 1
    }
  }
  false
}

///|
fn isTokenBreak(char : Char) -> Bool {
  isWhitespace(char) ||
  char == '，' ||
  char == '。' ||
  char == '！' ||
  char == '？' ||
  char == '；' ||
  char == '：' ||
  char == '、' ||
  char == '"' ||
  char == '\'' ||
  char == '（' ||
  char == '）' ||
  char == '【' ||
  char == '】'
}

///|
fn countUnmatchedLongTerms(reply : String, allOutputs : String) -> Int32 {
  let mut count = 0
  let current = StringBuilder()
  for char in reply {
    if isTokenBreak(char) {
      let token = current.to_string()
      if token.length() > 5 && !allOutputs.contains(token) {
        count += 1
      }
      current.reset()
    } else {
      current.write_char(char)
    }
  }
  let tail = current.to_string()
  if tail.length() > 5 && !allOutputs.contains(tail) {
    count += 1
  }
  count
}

///|
fn containsAnyCaseInsensitive(text : String, patterns : Array[String]) -> Bool {
  for pattern in patterns {
    if containsCaseInsensitive(text, pattern) {
      return true
    }
  }
  false
}

///|
pub fn verifyReply(
  reply : String,
  userMessage : String,
  toolResults : Array[ToolExecutionSummary],
) -> ReplyVerificationResult {
  let issues : Array[String] = []
  let mut severity = "ok"
  let trimmed = normalize(reply)

  if trimmed.length() < 20 {
    issues.push("回复过短")
    severity = "warn"
  }

  let errorMarkers = [
    "我无法", "我不能", "I cannot", "I can't", "调用失败", "请求失败",
    "API error", "network error", "未找到模型", "model not found", "invalid api key",
    "超出上下文", "context length exceeded",
  ]
  for marker in errorMarkers {
    if containsCaseInsensitive(reply, marker) {
      issues.push("包含错误标记：" + marker)
      severity = "error"
      break
    }
  }

  let completionMarkers = [
    "已完成", "已经完成", "任务完成", "已处理", "done", "completed",
    "finished",
  ]
  let hasCompletionMarker = containsAnyCaseInsensitive(reply, completionMarkers)
  if hasCompletionMarker && reply.length() < 100 {
    issues.push("声称完成但内容过短（疑似假完成）")
    if severity != "error" {
      severity = "warn"
    }
  }

  if hasRepeatedLines(reply) {
    issues.push("检测到重复内容（疑似循环输出）")
    if severity != "error" {
      severity = "warn"
    }
  }

  if !toolResults.is_empty() {
    let failedNames : Array[String] = []
    let outputsBuilder = StringBuilder()
    for item in toolResults {
      if !item.success {
        let mut exists = false
        for existing in failedNames {
          if existing == item.name {
            exists = true
          }
        }
        if !exists {
          failedNames.push(item.name)
        }
      }
      if !item.output.is_empty() {
        if !outputsBuilder.is_empty() {
          outputsBuilder.write_char(' ')
        }
        outputsBuilder.write_string(item.output)
      }
    }
    if !failedNames.is_empty() && hasCompletionMarker {
      let joined = StringBuilder()
      for index in 0..<failedNames.length() {
        if index > 0 {
          joined.write_string("、")
        }
        joined.write_string(failedNames[index])
      }
      issues.push(
        "工具 " + joined.to_string() + " 执行失败但回复声称完成",
      )
      if severity != "error" {
        severity = "warn"
      }
    }

    let allOutputs = outputsBuilder.to_string()
    let unmatchedTerms = countUnmatchedLongTerms(reply, allOutputs)
    if toolResults.length() >= 3 &&
      unmatchedTerms.to_double() > reply.length().to_double() / 10.0 {
      issues.push(
        "回复包含大量未在工具输出中出现的长词（疑似幻觉）",
      )
      if severity != "error" {
        severity = "warn"
      }
    }
  }

  let actionKeywords = [
    "请", "帮我", "创建", "修改", "删除", "添加", "执行", "运行",
    "查找", "搜索", "分析", "生成", "计算", "create", "modify", "delete",
    "add", "run", "find", "search", "analyze", "generate", "calculate",
  ]
  let genericPatterns = [
    "你可以", "你可以尝试", "建议", "consider", "you can", "try to", "perhaps",
    "maybe", "或许", "可能需要", "请参考", "参考以上", "以上是",
  ]
  if containsAnyCaseInsensitive(userMessage, actionKeywords) &&
    containsAnyCaseInsensitive(reply, genericPatterns) &&
    !hasCompletionMarker {
    issues.push(
      "用户请求具体操作但回复仅提供了泛泛建议（未闭环）",
    )
    if severity != "error" {
      severity = "warn"
    }
  }

  let rawScore = if severity == "error" {
    0.25
  } else if issues.is_empty() {
    1.0
  } else {
    let penalty = issues.length().to_double() * 0.15
    if 1.0 - penalty < 0.4 {
      0.4
    } else {
      1.0 - penalty
    }
  }
  let score = (rawScore * 100.0 + 0.5).to_int().to_double() / 100.0
  { valid: severity != "error", severity, issues, score, }
}

///|
fn primaryTool(round : LoopRoundSummary) -> String {
  if round.tools.length() == 0 {
    return ""
  }
  return round.tools[0]
}

///|
fn totalOutputLength(round : LoopRoundSummary) -> Int32 {
  let mut total : Int32 = 0
  for length in round.outputLengths {
    total += length
  }
  return total
}

///|
pub fn evaluateLoopProgress(
  rounds : Array[LoopRoundSummary],
  maxRounds : Int32,
  roundCount : Int32,
) -> String? {
  if roundCount >= maxRounds {
    return Some(
      "工具循环已达到上限 " +
      maxRounds.to_string() +
      " 轮，请确认任务是否已完成或需要人工介入。",
    )
  }
  let count = rounds.length()
  if count >= 3 {
    let lastSig = rounds[count - 1].signature
    if !lastSig.is_empty() &&
      rounds[count - 2].signature == lastSig &&
      rounds[count - 3].signature == lastSig {
      return Some(
        "连续 3 次工具调用未产生新进展：工具、参数和结果完全相同。",
      )
    }
  }
  if count >= 5 {
    let tool = primaryTool(rounds[count - 1])
    if !tool.is_empty() {
      let mut sameTool = true
      let mut diminishing = true
      let mut previousLength = totalOutputLength(rounds[count - 5])
      if previousLength <= 0 {
        diminishing = false
      }
      for index in (count - 4)..<count {
        let round = rounds[index]
        if primaryTool(round) != tool {
          sameTool = false
          break
        }
        let currentLength = totalOutputLength(round)
        if currentLength <= 0 || currentLength >= previousLength {
          diminishing = false
          break
        }
        previousLength = currentLength
      }
      if sameTool && diminishing {
        return Some(
          "工具循环已停止：连续 5 轮使用相同工具但产出递减，任务可能陷入无效循环，建议确认目标或缩小范围。",
        )
      }
    }
  }
  None
}
