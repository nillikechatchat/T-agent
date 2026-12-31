// 安全边界模块
// 1. 敏感命令拦截
// 2. Shell 执行限制（工作目录/超时/输出长度/环境隔离）
// 3. API Key 加密存储（re-export 自 crypto.ts）
// 4. 审计日志
// 5. SSRF 防护（re-export 自 crypto.ts）
// 6. 文件上传安全

export { encryptApiKey, decryptApiKey, isEncrypted, isSSRFSafe, isModelProviderUrlSafe } from '@/lib/crypto'

import { exec } from 'child_process'
import { promisify } from 'util'
import { MAX_FILE_SIZE, MAX_FILE_SIZE_LABEL } from '@/lib/constants'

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

// ============ 文件上传安全 ============
// 硬约束：workspace 和 knowledge base 文件上传必须有后端大小限制（5MB）

// 允许的文件扩展名白名单
const ALLOWED_FILE_EXTS = new Set([
  // 文档
  '.txt', '.md', '.markdown', '.pdf', '.doc', '.docx', '.rtf', '.odt',
  // 数据
  '.json', '.csv', '.tsv', '.xml', '.yaml', '.yml',
  // 代码
  '.js', '.ts', '.tsx', '.jsx', '.py', '.go', '.rs', '.java', '.c', '.cpp', '.h', '.hpp',
  '.cs', '.rb', '.php', '.swift', '.kt', '.scala', '.sh', '.bash', '.zsh',
  '.sql', '.html', '.htm', '.css', '.scss', '.less', '.vue', '.svelte',
  // 图片
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp', '.ico',
  // 音频
  '.mp3', '.wav', '.ogg', '.m4a',
  // 表格
  '.xls', '.xlsx', '.ods',
  // 压缩包
  '.zip', '.tar', '.gz', '.bz2', '.7z',
])

// 允许的 MIME 类型前缀（用于二次校验，防止改扩展名绕过）
const ALLOWED_MIME_PREFIXES = [
  'text/', 'application/json', 'application/pdf',
  'application/javascript', 'application/xml',
  'application/x-yaml', 'application/yaml',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument',
  'application/vnd.oasis.opendocument',
  'application/zip', 'application/x-tar', 'application/gzip', 'application/x-7z-compressed',
  'image/', 'audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/x-m4a',
  // 未知类型允许通过（部分系统不识别 .ts/.tsx 等，依赖扩展名白名单兜底）
  'application/octet-stream', 'inode/x-empty',
]

export interface FileValidationResult {
  valid: boolean
  reason?: string
}

/**
 * 校验上传文件的安全性
 * 检查项：文件名安全、大小限制、扩展名白名单、MIME 类型校验、双重扩展名攻击防护
 *
 * @param fileName 文件名（含扩展名）
 * @param fileSize 文件大小（字节）
 * @param mimeType MIME 类型
 */
export function validateUploadedFile(
  fileName: string,
  fileSize: number,
  mimeType: string
): FileValidationResult {
  // 1. 文件名安全校验
  if (!fileName || typeof fileName !== 'string') {
    return { valid: false, reason: '文件名为空' }
  }
  // 防止路径穿越（basename 已在 route 中处理，这里二次防御）
  if (fileName.includes('..') || fileName.includes('/') || fileName.includes('\\')) {
    return { valid: false, reason: '文件名包含非法路径字符' }
  }
  // 文件名长度限制
  if (fileName.length > 255) {
    return { valid: false, reason: '文件名过长（> 255 字符）' }
  }

  // 2. 文件大小校验（硬约束：5MB）
  if (!fileSize || fileSize <= 0) {
    return { valid: false, reason: '文件为空' }
  }
  if (fileSize > MAX_FILE_SIZE) {
    return { valid: false, reason: `文件过大（${(fileSize / 1024 / 1024).toFixed(2)}MB），最大允许 ${MAX_FILE_SIZE_LABEL}` }
  }

  // 3. 扩展名白名单校验
  const ext = '.' + fileName.split('.').pop()?.toLowerCase()
  if (!ext || !ALLOWED_FILE_EXTS.has(ext)) {
    return { valid: false, reason: `不允许的文件类型：${ext || '无扩展名'}` }
  }

  // 4. 双重扩展名攻击防护（如 image.jpg.exe）
  const parts = fileName.split('.')
  if (parts.length > 2) {
    // 检查倒数第二个扩展名是否为可执行类型
    const secondLastExt = '.' + parts[parts.length - 2].toLowerCase()
    const dangerousExts = ['.exe', '.bat', '.cmd', '.sh', '.ps1', '.vbs', '.dll', '.so', '.dylib']
    if (dangerousExts.includes(secondLastExt)) {
      return { valid: false, reason: `检测到可疑双重扩展名：${secondLastExt}` }
    }
  }

  // 5. MIME 类型校验（放宽：octet-stream 等通用类型允许通过，依赖扩展名白名单兜底）
  if (mimeType) {
    const mimeOk = ALLOWED_MIME_PREFIXES.some((p) => mimeType.startsWith(p))
    if (!mimeOk) {
      return { valid: false, reason: `不允许的 MIME 类型：${mimeType}` }
    }
  }

  return { valid: true }
}
