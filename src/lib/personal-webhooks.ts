import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { decryptApiKey, encryptApiKey } from '@/lib/crypto'
import { db } from '@/lib/db'
import {
  INBOX_KINDS,
  INBOX_PRIORITIES,
  upsertInboxItem,
  type InboxKind,
  type InboxPriority,
} from '@/lib/personal-inbox'

export const WEBHOOK_MAX_BYTES = 256 * 1024
export const WEBHOOK_MAX_ITEMS = 20
export const WEBHOOK_MAX_PER_MINUTE = 60
export const WEBHOOK_MAX_BATCHES_PER_AGENT = 10

export interface WebhookSecretView {
  id: string
  label: string
  secret: string
  createdAt: Date
  lastUsedAt: Date | null
}

function maskSecret(secret: string): string {
  if (secret.length <= 8) return '****'
  return `${secret.slice(0, 6)}****${secret.slice(-4)}`
}

export function signWebhookPayload(secret: string, body: string): string {
  return createHmac('sha256', secret).update(body, 'utf8').digest('hex')
}

export function verifyWebhookSignature(secret: string, body: string, signature: string): boolean {
  if (!secret || !signature) return false
  const expected = signWebhookPayload(secret, body)
  const normalized = signature.trim().toLowerCase().replace(/^sha256=/, '')
  const left = Buffer.from(expected, 'utf8')
  const right = Buffer.from(normalized, 'utf8')
  if (left.length !== right.length) return false
  return timingSafeEqual(left, right)
}

export function webhookSecretPrefix(secret: string): string {
  return secret.slice(0, 12)
}

export async function createWebhookSecret(agentId: string, label = '') {
  const secret = `whsec_${randomBytes(24).toString('hex')}`
  const created = await db.personalWebhookSecret.create({
    data: {
      agentId,
      label: label.trim().slice(0, 120) || 'Webhook',
      prefix: webhookSecretPrefix(secret),
      secretEnc: encryptApiKey(secret),
    },
    select: { id: true, label: true, prefix: true, createdAt: true, lastUsedAt: true },
  })
  return { ...created, secret, masked: maskSecret(secret) }
}

export async function listWebhookSecrets(agentId: string) {
  const rows = await db.personalWebhookSecret.findMany({
    where: { agentId },
    orderBy: { createdAt: 'desc' },
    select: { id: true, label: true, prefix: true, createdAt: true, lastUsedAt: true },
  })
  return rows
}

export async function revokeWebhookSecret(agentId: string, secretId: string) {
  const existing = await db.personalWebhookSecret.findFirst({ where: { id: secretId, agentId } })
  if (!existing) return false
  await db.personalWebhookSecret.delete({ where: { id: secretId } })
  return true
}

function readSecret(secretEnc: string): string {
  try {
    return decryptApiKey(secretEnc)
  } catch {
    return ''
  }
}

function normalizePriority(value: unknown): InboxPriority {
  return typeof value === 'string' && (INBOX_PRIORITIES as readonly string[]).includes(value)
    ? value as InboxPriority
    : 'medium'
}

function normalizeKind(value: unknown): InboxKind {
  return typeof value === 'string' && (INBOX_KINDS as readonly string[]).includes(value)
    ? value as InboxKind
    : 'message'
}

function parseDate(value: unknown): Date | null {
  if (typeof value !== 'string' || !value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

function readPayload(raw: string): { items: Array<Record<string, unknown>>; batchId: string } {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error('请求体不是合法 JSON')
  }
  if (!parsed || typeof parsed !== 'object') throw new Error('请求体必须是 JSON 对象或数组')
  const batchId = typeof (parsed as { batchId?: unknown }).batchId === 'string'
    ? (parsed as { batchId: string }).batchId.slice(0, 120)
    : ''
  const rawItems = Array.isArray(parsed)
    ? parsed
    : Array.isArray((parsed as { items?: unknown }).items)
      ? (parsed as { items: unknown[] }).items
      : [(parsed as Record<string, unknown>)]
  const items = rawItems.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
  return { items, batchId }
}

export interface WebhookReceipt {
  imported: number
  skipped: number
  items: Array<{ id: string; title: string; externalId: string | null }>
}

export async function receiveWebhook(
  agentId: string,
  rawBody: string,
  signature: string,
  now = new Date()
): Promise<{ status: 'ok'; receipt: WebhookReceipt } | { status: 'invalid_signature' | 'no_secret' | 'rate_limited' | 'invalid_payload'; error: string }> {
  const secrets = await db.personalWebhookSecret.findMany({
    where: { agentId },
    orderBy: { createdAt: 'desc' },
    select: { id: true, secretEnc: true, lastUsedAt: true },
    take: 20,
  })
  if (secrets.length === 0) {
    return { status: 'no_secret', error: '该智能体尚未配置 Webhook 密钥' }
  }
  const matched = secrets.find((row) => verifyWebhookSignature(readSecret(row.secretEnc), rawBody, signature))
  if (!matched) {
    return { status: 'invalid_signature', error: '签名校验失败' }
  }

  const minuteStart = new Date(Math.floor(now.getTime() / 60_000) * 60_000)
  const recentCount = await db.personalWebhookBatch.count({
    where: { agentId, receivedAt: { gte: minuteStart } },
  })
  if (recentCount >= WEBHOOK_MAX_PER_MINUTE) {
    return { status: 'rate_limited', error: 'Webhook 接收过于频繁，请稍后再试' }
  }

  let parsed: { items: Array<Record<string, unknown>>; batchId: string }
  try {
    parsed = readPayload(rawBody)
  } catch (error) {
    return { status: 'invalid_payload', error: (error as Error).message }
  }
  if (parsed.items.length === 0) {
    return { status: 'invalid_payload', error: '没有可导入的事件' }
  }
  if (parsed.items.length > WEBHOOK_MAX_ITEMS) {
    return { status: 'invalid_payload', error: `单次最多导入 ${WEBHOOK_MAX_ITEMS} 条事件` }
  }

  const batchExternalId = parsed.batchId
    ? `batch:${parsed.batchId}`
    : `batch:${matched.id}:${now.getTime()}`
  const existingBatch = await db.personalWebhookBatch.findUnique({
    where: { agentId_externalId: { agentId, externalId: batchExternalId } },
  })
  if (existingBatch) {
    return {
      status: 'ok',
      receipt: {
        imported: existingBatch.imported,
        skipped: existingBatch.skipped,
        items: [],
      },
    }
  }

  const batch = await db.personalWebhookBatch.create({
    data: {
      agentId,
      externalId: batchExternalId,
      secretId: matched.id,
      receivedAt: now,
      imported: 0,
      skipped: 0,
      metadata: JSON.stringify({ batchId: parsed.batchId }),
    },
    select: { id: true },
  })

  let imported = 0
  let skipped = 0
  const items: WebhookReceipt['items'] = []
  for (const raw of parsed.items) {
    const title = typeof raw.title === 'string' ? raw.title.trim() : ''
    if (!title) {
      skipped++
      continue
    }
    const externalId = typeof raw.externalId === 'string' && raw.externalId.trim()
      ? `${batchExternalId}:${raw.externalId.trim().slice(0, 160)}`
      : undefined
    try {
      const item = await upsertInboxItem({
        agentId,
        source: 'webhook',
        externalId,
        kind: normalizeKind(raw.kind),
        title,
        summary: typeof raw.summary === 'string' ? raw.summary : '',
        content: typeof raw.content === 'string' ? raw.content : '',
        sender: typeof raw.sender === 'string' ? raw.sender : '',
        url: typeof raw.url === 'string' ? raw.url : '',
        priority: normalizePriority(raw.priority),
        occurredAt: parseDate(raw.occurredAt),
        dueAt: parseDate(raw.dueAt),
        metadata: {
          batchId: parsed.batchId,
          batchRowId: batch.id,
          secretId: matched.id,
          source: 'webhook',
        },
      })
      imported++
      items.push({ id: item.id, title: item.title, externalId: item.externalId })
    } catch {
      skipped++
    }
  }

  await db.personalWebhookBatch.update({
    where: { id: batch.id },
    data: { imported, skipped },
  }).catch(() => {})
  await db.personalWebhookSecret.update({
    where: { id: matched.id },
    data: { lastUsedAt: now },
  }).catch(() => {})

  return { status: 'ok', receipt: { imported, skipped, items } }
}

export async function listWebhookBatches(agentId: string, limit = 20) {
  return db.personalWebhookBatch.findMany({
    where: { agentId },
    orderBy: { receivedAt: 'desc' },
    take: Math.min(100, Math.max(1, Math.floor(limit))),
    select: {
      id: true,
      externalId: true,
      secretId: true,
      imported: true,
      skipped: true,
      receivedAt: true,
    },
  })
}

export async function pruneWebhookBatches(now = new Date(), keepDays = 30) {
  const cutoff = new Date(now.getTime() - Math.max(1, keepDays) * 86_400_000)
  const result = await db.personalWebhookBatch.deleteMany({
    where: { receivedAt: { lt: cutoff } },
  })
  return result.count
}
