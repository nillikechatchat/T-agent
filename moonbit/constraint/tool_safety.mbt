///|
pub(all) struct ToolCallRisk {
  level : String
  score : Double
  reasons : Array[String]
  approval : String
}

///|
fn toolArgumentText(args : Json?) -> String {
  match args {
    Some(value) => value.stringify().to_lower()
    None => ""
  }
}

///|
fn hasPathTraversal(text : String) -> Bool {
  let compact = compactWhitespace(text)
  compact.contains("../") ||
  compact.contains("..\\") ||
  compact.contains("%2e%2e") ||
  compact.contains("%252e%252e")
}

///|
fn hasSensitivePath(text : String) -> Bool {
  let normalized = text.replace(old="\\", new="/")
  normalized.contains("/etc/passwd") ||
  normalized.contains("/etc/shadow") ||
  normalized.contains("/etc/sudoers") ||
  normalized.contains("/proc/self/environ") ||
  normalized.contains("/root/.ssh/") ||
  normalized.contains(".ssh/id_rsa") ||
  normalized.contains(".ssh/id_ed25519") ||
  normalized.contains(".aws/credentials") ||
  normalized.contains(".config/gcloud/credentials") ||
  normalized.contains(".docker/config.json") ||
  normalized.contains(".npmrc") ||
  normalized.contains(".env.local") ||
  normalized.contains(".env.production")
}

///|
fn hasDestructiveOperation(text : String) -> Bool {
  let compact = compactWhitespace(text)
  hasRootDelete(text) ||
  compact.contains("rm-rf/") ||
  compact.contains("rm-fr/") ||
  compact.contains("mkfs.") ||
  hasDiskWrite(text) ||
  compact.contains("shutdown") ||
  compact.contains("reboot") ||
  compact.contains("killall") ||
  compact.contains("iptables")
}

///|
fn hasSecretExfiltration(text : String) -> Bool {
  hasDownloadPipe(text, "curl") ||
  hasDownloadPipe(text, "wget") ||
  (text.contains("curl") && text.contains(".env")) ||
  (text.contains("wget") && text.contains(".env")) ||
  (text.contains("get-content") && text.contains(".env")) ||
  (text.contains("typeof") && text.contains("child_process"))
}

///|
pub fn analyzeToolCall(toolName : String, args : Json?) -> ToolCallRisk {
  let text = toolArgumentText(args)
  let tool = toolName.to_lower()
  let reasons : Array[String] = []
  let mut score = 0.0

  if hasPathTraversal(text) {
    reasons.push("path_traversal")
    score += 0.45
  }
  if hasSensitivePath(text) {
    reasons.push("sensitive_file")
    score += 0.4
  }
  if hasDestructiveOperation(text) {
    reasons.push("destructive_operation")
    score += 0.65
  }
  if hasSecretExfiltration(text) {
    reasons.push("secret_exfiltration")
    score += 0.5
  }
  if hasWord(text, "sudo") {
    reasons.push("privilege_escalation")
    score += 0.35
  }
  if tool.contains("database") &&
    (text.contains("drop table") || text.contains("truncate table") ||
      text.contains("delete from") || text.contains("alter table")) {
    reasons.push("database_mutation")
    score += 0.45
  }
  if text.contains("api_key=") || text.contains("authorization: bearer ") {
    reasons.push("credential_in_arguments")
    score += 0.25
  }

  let cappedScore = if score > 1.0 { 1.0 } else { score }
  let level = if cappedScore >= 0.7 {
    "critical"
  } else if cappedScore >= 0.4 {
    "high"
  } else if cappedScore > 0.0 {
    "medium"
  } else {
    "low"
  }
  let approval = if level == "critical" || level == "high" {
    "required"
  } else if level == "medium" {
    "review"
  } else {
    "none"
  }
  { level, score: (cappedScore * 100.0 + 0.5).to_int().to_double() / 100.0, reasons, approval }
}
