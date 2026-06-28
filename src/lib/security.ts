// 安全边界模块
// 1. 敏感命令拦截
// 2. Shell 执行限制（工作目录/超时/输出长度/环境隔离）
// 3. API Key 加密存储（re-export 自 crypto.ts）
// 4. 审计日志
// 5. SSRF 防护（re-export 自 crypto.ts）
// 6. 文件上传安全

export { encryptApiKey, decryptApiKey, isEncrypted, isSSRFSafe } from '@/lib/crypto'

import { exec } from 'child_process'
import { promisify } from 'util'
import { MAX_FILE_SIZE } from '@/lib/constants'

const execAsync = promisify(exec)

// ============ 敏感命令拦截 ============
const DANGEROUS_PATTERNS = [
  /rm\s+-rf\s+\/(?:\s|$)/,
  /rm\s+-rf\s+~/,
  /mkfs\./,
  /dd\s+.*of=\/dev\//,
  /:\(\)\{.*\};:/,
  /curl\s+.*\|\s*(sh|bash|zsh)/,
  /wget\s+.*\|\s*(sh|bash|zsh)/,
  /cat\s+.*\.env/,
  /cat\s+.*\/etc\/(passwd|shadow)/,
  /chmod\s+777\s+\//,
  /\bssh\b/,
  /\bscp\b/,
  /\bnc\b.*-l/,
  /\biptables\b/,
  /\bkillall\b/,
  /\bshutdown\b/,
  /\breboot\b/,
  /\bsudo\s+rm\b/,
  />\s*\/dev\/sd[a-z]/,
  /\bmv\s+.*\s+\/\s*$/,
]

export interface SecurityCheckResult {
  safe: boolean
  reason?: string
  pattern?: string
}

export function checkCommandSafety(command: string): SecurityCheckResult {
  const trimmed = command.trim()
  for (const pattern of DANGEROUS_PATTERNS) {
    if (pattern.test(trimmed)) {
      return { safe: false, reason: `检测到危险命令模式`, pattern: pattern.source }
    }
  }
  return { safe: true }
}

// ============ Shell 执行安全 ============
export interface ShellExecOptions {
  cwd?: string
  timeout?: number
  maxOutputLength?: number
  env?: Record<string, string>
  allowedCommands?: string[]
}

// 安全的环境变量：只保留必要的，移除 API Key 等敏感信息
// 注意：DATABASE_URL 含数据库凭据，不加入白名单
const SAFE_ENV_KEYS = new Set([
  'PATH', 'HOME', 'USER', 'SHELL', 'LANG', 'LC_ALL', 'TERM',
  'NODE_ENV', 'SYSTEMROOT', 'TEMP', 'TMP', 'PATHEXT', 'USERPROFILE', 'COMSPEC',
])

function sanitizeEnv(customEnv?: Record<string, string>): Record<string, string> {
  const safe: Record<string, string> = {}
  // 只保留白名单中的环境变量
  for (const key of SAFE_ENV_KEYS) {
    if (process.env[key]) safe[key] = process.env[key]!
  }
  // 叠加用户自定义的（但不允许覆盖 PATH/HOME 等关键变量）
  if (customEnv) {
    for (const [k, v] of Object.entries(customEnv)) {
      if (!['PATH', 'HOME', 'SHELL'].includes(k)) {
        safe[k] = v
      }
    }
  }
  return safe
}

// 命令注入防护：验证命令只包含安全字符
const SAFE_COMMAND_REGEX = /^[a-zA-Z0-9\s\-_.\/:@"'=,]+$/

export function validateCommand(command: string): { valid: boolean; reason?: string } {
  if (!command || command.length > 1000) {
    return { valid: false, reason: '命令为空或过长' }
  }
  // 检查危险字符（命令注入常见手法）
  const dangerousChars = [';', '|', '&', '`', '$', '(', ')', '{', '}', '<', '>', '\n', '\r']
  for (const ch of dangerousChars) {
    if (command.includes(ch)) {
      return { valid: false, reason: `命令包含危险字符: ${ch}` }
    }
  }
  return { valid: true }
}

// ============ 审计日志 ============
export interface AuditLogEntry {
  timestamp: string
  action: string
  agentId?: string
  runtime?: string
  command?: string
  input?: string
  output?: string
  status: 'success' | 'failed' | 'blocked' | 'timeout'
  duration?: number
  reason?: string
}

const auditLogs: AuditLogEntry[] = []
const MAX_AUDIT_LOGS = 1000

export function logAudit(entry: Omit<AuditLogEntry, 'timestamp'>): void {
  const fullEntry: AuditLogEntry = { ...entry, timestamp: new Date().toISOString() }
  auditLogs.push(fullEntry)
  if (auditLogs.length > MAX_AUDIT_LOGS) auditLogs.shift()
  console.log(`[AUDIT] ${fullEntry.timestamp} ${fullEntry.action} ${fullEntry.status} ${fullEntry.reason || ''}`)
}

export function getAuditLogs(limit = 50): AuditLogEntry[] {
  return auditLogs.slice(-limit).reverse()
}

export function clearAuditLogs(): void {
  auditLogs.length = 0
}
