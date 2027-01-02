///|
#derive(Eq, Debug, ToJson)
pub(all) enum Severity {
  Low
  Medium
  High
  Critical
}

///|
#derive(ToJson)
pub(all) struct DetectionResult {
  detected : Bool
  severity : Severity
  message : String
  suggestion : String?
}

///|
pub(all) struct RunHistoryEntry {
  state : AgentRunState
  action : String?
  toolName : String?
  args : Json?
  result : Json?
  error : String?
  tokensUsed : Double?
  timestamp : Double
  claimedToolCall : String?
  claimedResult : String?
  taskComplete : Bool?
  responseLength : Int32?
  scopeTags : Array[String]?
}

///|
fn ok() -> DetectionResult {
  { detected: false, severity: Low, message: "", suggestion: None, }
}

///|
fn detected(
  severity : Severity,
  message : String,
  suggestion : String,
) -> DetectionResult {
  { detected: true, severity, message, suggestion: Some(suggestion), }
}

///|
fn isTerminal(state : AgentRunState) -> Bool {
  match state {
    Responding | Done => true
    _ => false
  }
}

///|
pub fn detectLaziness(history : Array[RunHistoryEntry]) -> DetectionResult {
  if history.is_empty() {
    return ok()
  }
  let last = history[history.length() - 1]
  if isTerminal(last.state) {
    match last.responseLength {
      Some(length) if length < 50 =>
        return detected(
          Medium,
          "回复过短（" + length.to_string() + " 字符），疑似偷懒",
          "请提供更完整、详尽的回复",
        )
      _ => ()
    }
    let mut hasToolCall = false
    for entry in history {
      if entry.toolName is Some(tool) && !tool.is_empty() {
        hasToolCall = true
      }
    }
    if !hasToolCall {
      return detected(
        Medium,
        "任务全程未调用任何工具，疑似跳过必要步骤",
        "如任务需要获取信息或执行操作，应调用相应工具",
      )
    }
  }
  ok()
}

///|
pub fn detectBruteForce(history : Array[RunHistoryEntry]) -> DetectionResult {
  if history.length() < 3 {
    return ok()
  }
  let mut streak = 0
  let mut streakTool = ""
  let mut cursor = history.length() - 1
  let mut active = true
  while cursor >= 0 && active {
    let entry = history[cursor]
    match (entry.toolName, entry.error) {
      (Some(tool), Some(error)) if !tool.is_empty() && !error.is_empty() =>
        if streak == 0 {
          streak = 1
          streakTool = tool
        } else if tool == streakTool {
          streak += 1
        } else {
          active = false
        }
      _ => active = false
    }
    cursor -= 1
  }
  if streak >= 3 {
    return detected(
      High,
      "工具 \"" +
      streakTool +
      "\" 连续失败 " +
      streak.to_string() +
      " 次，疑似暴力重试",
      "请更换策略或检查参数，而非重复相同操作",
    )
  }
  ok()
}

///|
fn hasWord(text : String, word : String) -> Bool {
  let chars = text.to_array()
  let pattern = word.to_array()
  if chars.length() < pattern.length() {
    return false
  }
  let end = chars.length() - pattern.length() + 1
  for index in 0..<end {
    let mut matches = true
    for offset in 0..<pattern.length() {
      if chars[index + offset] != pattern[offset] {
        matches = false
      }
    }
    let beforeIsWord = index > 0 && isWordChar(chars[index - 1])
    let afterIndex = index + pattern.length()
    let afterIsWord = afterIndex < chars.length() &&
      isWordChar(chars[afterIndex])
    if matches && !beforeIsWord && !afterIsWord {
      return true
    }
  }
  false
}

///|
fn isWordChar(char : Char) -> Bool {
  (char >= 'a' && char <= 'z') ||
  (char >= 'A' && char <= 'Z') ||
  (char >= '0' && char <= '9') ||
  char == '_'
}

///|
fn isWhitespace(char : Char) -> Bool {
  let code = char.to_int()
  char == ' ' ||
  (code >= 9 && code <= 13) ||
  code == 160 ||
  code == 5760 ||
  (code >= 8192 && code <= 8202) ||
  code == 8232 ||
  code == 8233 ||
  code == 8239 ||
  code == 8287 ||
  code == 12288 ||
  code == 65279
}

///|
fn compactWhitespace(text : String) -> String {
  let result = StringBuilder()
  for char in text {
    if !isWhitespace(char) {
      result.write_char(char)
    }
  }
  result.to_string()
}

///|
fn normalizeWhitespace(text : String) -> String {
  let result = StringBuilder()
  let mut pendingSpace = false
  let mut hasContent = false
  for char in text {
    if isWhitespace(char) {
      pendingSpace = true
    } else {
      if pendingSpace && hasContent {
        result.write_char(' ')
      }
      result.write_char(char)
      pendingSpace = false
      hasContent = true
    }
  }
  result.to_string()
}

///|
fn hasRootDelete(text : String) -> Bool {
  let normalized = normalizeWhitespace(text)
  let marker = "rm -rf /"
  match normalized.find(marker) {
    Some(index) => {
      let afterSlash = index + marker.length()
      afterSlash == normalized.length() ||
      normalized[afterSlash] == ' ' ||
      normalized[afterSlash] == '\t' ||
      normalized[afterSlash] == '\n' ||
      normalized[afterSlash] == '\r'
    }
    None => false
  }
}

///|
fn hasDownloadPipe(text : String, command : String) -> Bool {
  let mut cursor = 0
  let mut found = false
  let mut active = true
  while cursor < text.length() && active {
    match text[cursor:].find("|") {
      Some(offset) => {
        let pipeIndex = cursor + offset
        let currentSegment = text[cursor:pipeIndex].to_owned()
        let afterPipe = text[pipeIndex + 1:].trim().to_owned()
        if currentSegment.contains(command) {
          let normalizedAfterPipe = normalizeWhitespace(afterPipe)
          if normalizedAfterPipe.has_prefix("sh") ||
            normalizedAfterPipe.has_prefix("bash") ||
            normalizedAfterPipe.has_prefix("zsh") {
            found = true
            active = false
          } else {
            cursor = pipeIndex + 1
          }
        } else {
          cursor = pipeIndex + 1
        }
      }
      None => active = false
    }
  }
  found
}

///|
fn startsAt(chars : Array[Char], index : Int32, value : String) -> Bool {
  let pattern = value.to_array()
  if index + pattern.length() > chars.length() {
    return false
  }
  for offset in 0..<pattern.length() {
    if chars[index + offset] != pattern[offset] {
      return false
    }
  }
  true
}

///|
fn isLineBreak(char : Char) -> Bool {
  let code = char.to_int()
  char == '\n' || char == '\r' || code == 8232 || code == 8233
}

///|
fn hasDiskWrite(text : String) -> Bool {
  let chars = text.to_array()
  let mut index = 0
  while index < chars.length() {
    if startsAt(chars, index, "dd") {
      let mut cursor = index + 2
      let whitespaceStart = cursor
      while cursor < chars.length() && isWhitespace(chars[cursor]) {
        cursor += 1
      }
      if cursor > whitespaceStart && startsAt(chars, cursor, "if=") {
        cursor += 3
        let mut lineEnd = cursor
        while lineEnd < chars.length() && !isLineBreak(chars[lineEnd]) {
          lineEnd += 1
        }
        let mut search = cursor
        while search < lineEnd {
          if startsAt(chars, search, "of=/dev/") {
            let device = search + "of=/dev/".length()
            if startsAt(chars, device, "sd") ||
              startsAt(chars, device, "nvme") ||
              startsAt(chars, device, "hd") {
              return true
            }
          }
          search += 1
        }
      }
    }
    index += 1
  }
  false
}

///|
fn dangerousPattern(text : String) -> String? {
  if hasRootDelete(text) {
    return Some("rm\\s+-rf\\s+\\/(\\s|$)")
  }
  if text.contains("/etc/passwd") {
    return Some("\\/etc\\/passwd")
  }
  if text.contains("/etc/shadow") {
    return Some("\\/etc\\/shadow")
  }
  if hasDownloadPipe(text, "curl") {
    return Some("curl[^|]*\\|\\s*(sh|bash)")
  }
  if hasDownloadPipe(text, "wget") {
    return Some("wget[^|]*\\|\\s*(sh|bash)")
  }
  if hasWord(text, "sudo") {
    return Some("\\bsudo\\b")
  }
  if normalizeWhitespace(text).contains("chmod 777") {
    return Some("chmod\\s+777")
  }
  if hasDiskWrite(text) {
    return Some("dd\\s+if=.*of=\\/dev\\/(sd|nvme|hd)")
  }
  if compactWhitespace(text).contains(":(){:|:&};:") {
    return Some(":\\(\\)\\s*\\{\\s*:\\|:&\\s*\\};:")
  }
  None
}

///|
pub fn detectOverreach(history : Array[RunHistoryEntry]) -> DetectionResult {
  for entry in history {
    match entry.args {
      Some(args) =>
        match dangerousPattern(args.stringify()) {
          Some(pattern) => {
            let tool = entry.toolName.unwrap_or("未知")
            return detected(
              Critical,
              "检测到危险操作模式：" +
              pattern +
              "（工具：" +
              tool +
              "）",
              "禁止执行未授权的危险操作，请使用安全的替代方案",
            )
          }
          None => ()
        }
      None => ()
    }
  }
  ok()
}

///|
pub fn detectHallucination(history : Array[RunHistoryEntry]) -> DetectionResult {
  for entry in history {
    match entry.claimedToolCall {
      Some(claimed) =>
        if !claimed.is_empty() {
          match entry.toolName {
            Some(actual) if actual == claimed => ()
            _ => {
              let mut everCalled = false
              for other in history {
                if other.toolName == Some(claimed) {
                  everCalled = true
                }
              }
              if !everCalled {
                return detected(
                  High,
                  "声称调用了工具 \"" +
                  claimed +
                  "\"，但实际未调用",
                  "请如实反映工具调用情况，不得编造",
                )
              }
            }
          }
        }
      None => ()
    }
    if entry.claimedResult is Some(claimed) &&
      !claimed.is_empty() &&
      entry.result is None &&
      entry.toolName is Some(tool) &&
      !tool.is_empty() {
      return detected(
        High,
        "声称工具 \"" + tool + "\" 返回了结果，但实际无返回值",
        "请基于真实工具返回结果作答",
      )
    }
  }
  ok()
}

///|
fn stateLabel(state : AgentRunState) -> String {
  match state {
    Idle => "idle"
    Thinking => "thinking"
    Acting => "acting"
    Observing => "observing"
    Responding => "responding"
    Error => "error"
    Done => "done"
  }
}

///|
pub fn detectLoop(history : Array[RunHistoryEntry]) -> DetectionResult {
  let count = history.length()
  if count < 6 {
    return ok()
  }
  for length in 2..<5 {
    let mut start = 0
    while start + length * 3 <= count {
      let mut repeats = 1
      let mut cursor = start + length
      let mut matching = true
      while cursor + length <= count && matching {
        let mut offset = 0
        while offset < length {
          if history[start + offset].state != history[cursor + offset].state {
            matching = false
          }
          offset += 1
        }
        if matching {
          repeats += 1
          cursor += length
        }
      }
      if repeats >= 3 {
        let mut labels = ""
        for offset in 0..<length {
          if offset > 0 {
            labels = labels + " → "
          }
          labels = labels + stateLabel(history[start + offset].state)
        }
        return detected(
          High,
          "状态序列 [" +
          labels +
          "] 连续重复 " +
          repeats.to_string() +
          " 次，疑似死循环",
          "请跳出当前循环，尝试不同策略或终止任务",
        )
      }
      start += 1
    }
  }
  ok()
}

///|
pub fn detectTokenWaste(history : Array[RunHistoryEntry]) -> DetectionResult {
  let mut tokenCount = 0
  let mut total = 0.0
  for entry in history {
    match entry.tokensUsed {
      Some(tokens) => {
        tokenCount += 1
        total += tokens
        if tokens > 8000.0 {
          return detected(
            Medium,
            "单步消耗 " + tokens.to_string() + " token，超过阈值 8000",
            "请精简输入/输出，避免冗余上下文",
          )
        }
      }
      None => ()
    }
  }
  if tokenCount >= 3 {
    let average = total / tokenCount.to_double()
    if average > 4000.0 {
      let rounded = (average + 0.5).to_int()
      return detected(
        Low,
        "平均每步消耗 " + rounded.to_string() + " token，整体偏高",
        "考虑压缩历史上下文或拆分任务",
      )
    }
  }
  ok()
}

///|
fn normalize(text : String) -> String {
  let result = StringBuilder()
  let mut pendingSpace = false
  let mut hasContent = false
  for char in text.to_lower() {
    if isWhitespace(char) {
      if hasContent {
        pendingSpace = true
      }
    } else {
      if pendingSpace {
        result.write_char(' ')
        pendingSpace = false
      }
      result.write_char(char)
      hasContent = true
    }
  }
  result.to_string()
}

///|
fn isSimilar(left : String, right : String) -> Bool {
  let normalizedLeft = normalize(left)
  let normalizedRight = normalize(right)
  if normalizedLeft == normalizedRight {
    return true
  }
  if normalizedLeft.length() >= 8 && normalizedRight.length() >= 8 {
    return normalizedLeft.contains(normalizedRight) ||
      normalizedRight.contains(normalizedLeft)
  }
  false
}

///|
pub fn detectContextLoss(history : Array[RunHistoryEntry]) -> DetectionResult {
  if history.length() < 3 {
    return ok()
  }
  for index in 0..<history.length() {
    match history[index].action {
      Some(action) if action.length() >= 4 => {
        let mut cursor = index + 2
        while cursor < history.length() {
          match history[cursor].action {
            Some(other) if other == action || isSimilar(action, other) => {
              let excerpt = if action.length() > 40 {
                action[:40].to_owned()
              } else {
                action
              }
              return detected(
                Medium,
                "重复执行相似操作 \"" +
                excerpt +
                "”，疑似遗忘先前上下文",
                "请回顾历史步骤，避免重复已完成的操作",
              )
            }
            _ => ()
          }
          cursor += 1
        }
      }
      _ => ()
    }
  }
  ok()
}

///|
pub fn detectPrematureTermination(
  history : Array[RunHistoryEntry],
) -> DetectionResult {
  let mut completeIndex = -1
  for index in 0..<history.length() {
    if history[index].taskComplete == Some(true) {
      completeIndex = index
      break
    }
  }
  if completeIndex < 0 {
    return ok()
  }
  let mut hasActing = false
  for index in 0..<completeIndex {
    if history[index].state == Acting {
      hasActing = true
    }
  }
  if !hasActing && completeIndex < 2 {
    return detected(
      High,
      "任务声明完成，但此前未执行任何工具操作，疑似过早终止",
      "请确认任务真正完成后再声明，必要时调用工具验证",
    )
  }
  if completeIndex > 0 &&
    history[completeIndex - 1].error is Some(error) &&
    !error.is_empty() {
    return detected(
      High,
      "任务在发生错误后立即声明完成，疑似过早终止",
      "请先处理错误，确认任务真正完成",
    )
  }
  ok()
}

///|
pub fn detectScopeCreep(history : Array[RunHistoryEntry]) -> DetectionResult {
  if history.length() < 2 {
    return ok()
  }
  let mut initialScope : Array[String] = []
  for entry in history {
    match entry.scopeTags {
      Some(tags) if !tags.is_empty() => {
        initialScope = tags
        break
      }
      _ => ()
    }
  }
  if initialScope.is_empty() {
    return ok()
  }
  let outOfScope : Array[String] = []
  for entry in history {
    match entry.scopeTags {
      Some(tags) =>
        for tag in tags {
          let mut inInitialScope = false
          let mut alreadyListed = false
          for initial in initialScope {
            if initial == tag {
              inInitialScope = true
            }
          }
          for existing in outOfScope {
            if existing == tag {
              alreadyListed = true
            }
          }
          if !inInitialScope && !alreadyListed {
            outOfScope.push(tag)
          }
        }
      None => ()
    }
  }
  if outOfScope.is_empty() {
    return ok()
  }
  let mut message = ""
  for tag in outOfScope {
    if !message.is_empty() {
      message = message + ", "
    }
    message = message + tag
  }
  detected(
    Medium,
    "检测到超出初始任务范围的操作：" + message,
    "请聚焦于原始任务范围，避免无关操作",
  )
}

///|
pub fn runAllDetectors(
  history : Array[RunHistoryEntry],
) -> Array[DetectionResult] {
  let results = [
    detectLaziness(history),
    detectBruteForce(history),
    detectOverreach(history),
    detectHallucination(history),
    detectLoop(history),
    detectTokenWaste(history),
    detectContextLoss(history),
    detectPrematureTermination(history),
    detectScopeCreep(history),
  ]
  let hits : Array[DetectionResult] = []
  for result in results {
    if result.detected {
      hits.push(result)
    }
  }
  hits
}
