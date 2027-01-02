///|
/// Token 估算：CJK 字符按 1 token，其余字符按 4 字符 ≈ 1 token，
/// 与 TypeScript 侧 estimateTokens 保持同一口径，便于预算规划结果一致。
pub fn estimateTokens(content : String) -> Int {
  if content.is_empty() {
    return 0
  }
  let mut cjk = 0
  let mut latin = 0
  for char in content {
    let code = char.to_int()
    let is_cjk =
      (code >= 0x3400 && code <= 0x9FFF) ||
      (code >= 0xF900 && code <= 0xFAFF) ||
      (code >= 0x3040 && code <= 0x30FF) ||
      (code >= 0xAC00 && code <= 0xD7AF)
    if is_cjk {
      cjk += 1
    } else {
      latin += 1
    }
  }
  cjk + (latin + 3) / 4
}

///|
/// 命令行安全判定：返回命中原因（空字符串表示安全）。
/// 与 TypeScript checkCommandSafety 的规则保持一致，供运行时统一调用。
pub fn checkCommandSafety(command : String) -> String {
  let normalized = command.to_lower().replace(old="\\", new="/")
  let compact = normalizeWhitespace(normalized)
  if hasRootDelete(compact) || compact.contains("rm -rf ~") {
    return "检测到危险命令模式"
  }
  if compact.contains("mkfs.") || hasDiskWrite(compact) {
    return "检测到危险命令模式"
  }
  if compact.contains(":(){") {
    return "检测到危险命令模式"
  }
  if hasDownloadPipe(normalized, "curl") || hasDownloadPipe(normalized, "wget") {
    return "检测到危险命令模式"
  }
  if (compact.contains("cat") || compact.contains("less") || compact.contains("more")) &&
    (compact.contains("/etc/passwd") || compact.contains("/etc/shadow")) {
    return "检测到危险命令模式"
  }
  if (compact.contains("cat") || compact.contains("less") || compact.contains("more")) &&
    compact.contains(".env") {
    return "检测到危险命令模式"
  }
  if hasWord(compact, "chmod") && compact.contains("777") && compact.contains("/") {
    return "检测到危险命令模式"
  }
  if compact.contains("ssh ") || compact.contains("scp ") {
    return "检测到危险命令模式"
  }
  if compact.contains("nc -l") || compact.contains("iptables") ||
    compact.contains("killall") || compact.contains("shutdown") ||
    compact.contains("reboot") {
    return "检测到危险命令模式"
  }
  if compact.contains("sudo") && compact.contains("rm") {
    return "检测到危险命令模式"
  }
  if compact.contains("> /dev/sd") || compact.contains("> /dev/nvme") ||
    compact.contains(">/dev/sd") || compact.contains(">/dev/nvme") {
    return "检测到危险命令模式"
  }
  if compact.contains("mv ") && (compact.contains(" /") || compact.contains(" ~")) {
    return "检测到危险命令模式"
  }
  ""
}
