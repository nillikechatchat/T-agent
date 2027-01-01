// 加密工具函数（纯 crypto，不含 child_process，可用于客户端安全导入）
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'crypto'

const ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || ''
const SALT = 't-agent-salt-v1'
const KEY_LENGTH = 32
const DEV_FALLBACK_KEY = 't-agent-default-key-change-in-production'
const PLACEHOLDER_KEYS = new Set([
  'change-this-to-a-random-secret',
  DEV_FALLBACK_KEY,
  't-agent-login-challenge-dev-secret',
  't-agent-download-dev-key',
])

export function isEncryptionKeySafe(value: string | undefined = ENCRYPTION_KEY): boolean {
  const key = value?.trim() || ''
  if (key.length < 32 || PLACEHOLDER_KEYS.has(key)) return false
  const lower = key.toLowerCase()
  return !lower.includes('change-this') && !lower.includes('replace-with')
}

function getEncryptionKey(): string {
  if (!isEncryptionKeySafe(ENCRYPTION_KEY)) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('[Security] 生产环境必须设置至少 32 位随机 ENCRYPTION_KEY，且不能使用示例占位值')
    }
    return DEV_FALLBACK_KEY
  }
  return ENCRYPTION_KEY
}

const globalForEncryption = globalThis as unknown as {
  __tagentEncryptionKey?: { secret: string; key: Buffer }
}

function deriveKey(): Buffer {
  const secret = getEncryptionKey()
  const cached = globalForEncryption.__tagentEncryptionKey
  if (cached?.secret === secret) return cached.key
  const key = scryptSync(secret, SALT, KEY_LENGTH)
  globalForEncryption.__tagentEncryptionKey = { secret, key }
  return key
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

export function isSSRFSafe(url: string): boolean {
  const BLOCKED_HOSTS = [
    'localhost', '127.0.0.1', '0.0.0.0', '::1',
    '::', '0:0:0:0:0:0:0:1',
    '169.254.169.254', 'metadata.google.internal', '100.100.100.200',
  ]
  const BLOCKED_IP_PREFIXES = [
    '0.', '127.', '169.254.',
    '10.', '172.16.', '172.17.', '172.18.', '172.19.', '172.20.',
    '172.21.', '172.22.', '172.23.', '172.24.', '172.25.', '172.26.',
    '172.27.', '172.28.', '172.29.', '172.30.', '172.31.',
    '192.168.', 'fc', 'fd', 'fe80:', '::ffff:',
  ]
  try {
    const parsed = new URL(url)
    const rawHostname = parsed.hostname.toLowerCase()
    const hostname = rawHostname.replace(/^\[|\]$/g, '')
    if (BLOCKED_HOSTS.includes(hostname)) return false
    if (BLOCKED_IP_PREFIXES.some(prefix => hostname.startsWith(prefix))) return false
    const ipv4Match = hostname.match(/^100\.(\d+)\./)
    if (ipv4Match) {
      const secondOctet = Number(ipv4Match[1])
      if (secondOctet >= 64 && secondOctet <= 127) return false
    }
    if (!['http:', 'https:'].includes(parsed.protocol)) return false
    return true
  } catch {
    return false
  }
}

/// 模型服务商允许本地与内网部署（Ollama、LM Studio、OneAPI 等），
/// 仍限制为 HTTP(S) 并阻止云元数据地址；其他连接继续使用 isSSRFSafe。
export function isModelProviderUrlSafe(url: string): boolean {
  try {
    const parsed = new URL(url)
    if (!['http:', 'https:'].includes(parsed.protocol)) return false
    const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '')
    const blockedHosts = new Set([
      'metadata.google.internal',
      '100.100.100.200',
    ])
    if (blockedHosts.has(hostname)) return false
    const ipv4 = hostname.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/)
    if (ipv4) {
      const octets = [1, 2, 3, 4].map(index => Number(ipv4[index]))
      if (octets[0] === 169 && octets[1] === 254) return false
      if (octets[0] === 100 && octets[1] >= 64 && octets[1] <= 127) return false
    }
    return true
  } catch {
    return false
  }
}
