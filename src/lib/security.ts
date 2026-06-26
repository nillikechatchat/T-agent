// 安全边界模块
// 1. 敏感命令拦截
// 2. Shell 执行限制（工作目录/超时/输出长度/环境隔离）
// 3. API Key 加密存储
// 4. 审计日志
// 5. SSRF 防护
// 6. 文件上传安全

import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'crypto'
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

// ============ API Key 加密存储 ============
// 生产环境必须设置 ENCRYPTION_KEY，否则拒绝启动加密功能
const ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || ''
const SALT = 't-agent-salt-v1'
const KEY_LENGTH = 32

function getEncryptionKey(): string {
  if (!ENCRYPTION_KEY) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('[Security] 生产环境必须设置 ENCRYPTION_KEY 环境变量')
    }
    console.warn('[Security] 警告：未设置 ENCRYPTION_KEY，使用默认密钥（仅限开发环境）')
    return 't-agent-default-key-change-in-production'
  }
  return ENCRYPTION_KEY
}

function deriveKey(): Buffer {
  return scryptSync(getEncryptionKey(), SALT, KEY_LENGTH)
}

export function encryptApiKey(plaintext: string): string {
  const key = deriveKey()
  const iv = randomBytes(16)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const authTag = cipher.getAuthTag()
  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`
}

export function decryptApiKey(ciphertext: string): string {
  try {
    const parts = ciphertext.split(':')
    if (parts.length !== 3) return ciphertext
    const key = deriveKey()
    const iv = Buffer.from(parts[0], 'hex')
    const authTag = Buffer.from(parts[1], 'hex')
    const encrypted = Buffer.from(parts[2], 'hex')
    const decipher = createDecipheriv('aes-256-gcm', key, iv)
    decipher.setAuthTag(authTag)
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()])
    return decrypted.toString('utf8')
  } catch {
    return ciphertext
  }
}

export function isEncrypted(value: string): boolean {
  const parts = value.split(':')
  return parts.length === 3 && parts.every(p => /^[0-9a-f]+$/i.test(p))
}

// ============ SSRF 防护 ============
const BLOCKED_HOSTS = [
  'localhost', '127.0.0.1', '0.0.0.0', '::1',
  '169.254.169.254', // AWS metadata
  'metadata.google.internal',
  '100.100.100.200', // Aliyun metadata
]

const BLOCKED_IP_PREFIXES = [
  '10.', '172.16.', '172.17.', '172.18.', '172.19.', '172.20.',
  '172.21.', '172.22.', '172.23.', '172.24.', '172.25.', '172.26.',
  '172.27.', '172.28.', '172.29.', '172.30.', '172.31.',
  '192.168.', 'fc', 'fd',
]

export function isSSRFSafe(url: string): boolean {
  try {
    const parsed = new URL(url)
    const hostname = parsed.hostname.toLowerCase()
    // 检查黑名单
    if (BLOCKED_HOSTS.includes(hostname)) return false
    // 检查内网 IP 前缀
    if (BLOCKED_IP_PREFIXES.some(prefix => hostname.startsWith(prefix))) return false
    // 只允许 http/https
    if (!['http:', 'https:'].includes(parsed.protocol)) return false
    return true
  } catch {
    return false
  }
}

// ============ 文件上传安全 ============
const ALLOWED_EXTENSIONS = new Set([
  '.txt', '.md', '.json', '.csv', '.tsv', '.xml', '.yaml', '.yml',
  '.js', '.ts', '.py', '.go', '.rs', '.java', '.c', '.cpp', '.h',
  '.sh', '.sql', '.html', '.css',
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.pdf',
])

export function validateUploadedFile(filename: string, size: number, mimeType: string): { valid: boolean; reason?: string } {
  if (size > MAX_FILE_SIZE) {
    return { valid: false, reason: `文件大小 ${size} 超过限制 ${MAX_FILE_SIZE}` }
  }
  const ext = '.' + (filename.split('.').pop() || '').toLowerCase()
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return { valid: false, reason: `文件类型 ${ext} 不被允许` }
  }
  // 检查文件名安全（防止路径穿越）
  if (filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
    return { valid: false, reason: '文件名包含非法字符' }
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
