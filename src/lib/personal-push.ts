import { createHmac, randomBytes } from 'node:crypto'
import { decryptApiKey, encryptApiKey, isSSRFSafe } from '@/lib/crypto'
import { db } from '@/lib/db'
import { isQuietHours, resolveAgentQuietHours } from '@/lib/personal-quiet-hours'

export const PERSONAL_PUSH_PREF_KEY = 'personal.pushChannels'
export const PERSONAL_PUSH_EVENTS = [
  'briefing',
  'daily_plan',
  'weekly_review',
  'reminder',
  'inbox_priority',
  'triage_result',
  'inbox_patrol',
  'billing_reminder',
] as const
export type PersonalPushEvent = (typeof PERSONAL_PUSH_EVENTS)[number]
export const PERSONAL_PUSH_MAX_CHANNELS = 10
export const PERSONAL_PUSH_TIMEOUT_MS = 10_000
export const PERSONAL_PUSH_MAX_SENT_KEYS = 50
export const PERSONAL_PUSH_MAX_ATTEMPTS = 5
export const PERSONAL_PUSH_RETRY_BASE_MS = 5 * 60_000
export const PERSONAL_PUSH_RETRY_MAX_MS = 6 * 60 * 60_000
export const PERSONAL_PUSH_MAX_PENDING = 20
export const PERSONAL_PUSH_MAX_HISTORY = 20

interface PushPendingDelivery {
  id: string
  event: PersonalPushEvent
  dedupeKey: string
  payload: Record<string, unknown>
  attempts: number
  nextAttemptAt: string
  createdAt: string
  lastError: string
}

export interface PersonalPushDeliveryLogEntry {
  id: string
  event: string
  dedupeKey: string
  status: 'delivered' | 'failed'
  attempts: number
  error: string
  at: string
  payload?: Record<string, unknown>
}

export type PersonalPushDeliveryView = Omit<PersonalPushDeliveryLogEntry, 'payload'> & {
  retryable: boolean
}

export type PersonalPushRetryResult =
  | { ok: true; delivered: boolean; error?: string }
  | { ok: false; reason: 'not_found' | 'already_delivered' | 'disabled' | 'expired' }

interface StoredPushChannel {
  id: string
  name: string
  url: string
  secretEnc: string
  events: PersonalPushEvent[]
  enabled: boolean
  createdAt: string
  lastDeliveryAt: string
  lastError: string
  sentKeys: string[]
  pending: PushPendingDelivery[]
  history: PersonalPushDeliveryLogEntry[]
}

export interface PersonalPushChannelView {
  id: string
  name: string
  url: string
  events: PersonalPushEvent[]
  enabled: boolean
  createdAt: string
  lastDeliveryAt: string
  lastError: string
  pendingCount: number
  deliveries: Array<Omit<PersonalPushDeliveryLogEntry, 'payload'>>
}

export interface PersonalPushDispatchResult {
  delivered: number
  failed: number
  skipped: number
}

function maskPushUrl(url: string): string {
  try {
    const parsed = new URL(url)
    return `${parsed.protocol}//${parsed.host}${parsed.pathname}`
  } catch {
    return ''
  }
}

function normalizePushEvents(value: unknown): PersonalPushEvent[] {
  if (!Array.isArray(value)) return [...PERSONAL_PUSH_EVENTS]
  const picked: PersonalPushEvent[] = []
  for (const item of value) {
    if (typeof item !== 'string') continue
    if ((PERSONAL_PUSH_EVENTS as readonly string[]).includes(item) && !picked.includes(item as PersonalPushEvent)) {
      picked.push(item as PersonalPushEvent)
    }
  }
  return picked.length > 0 ? picked : [...PERSONAL_PUSH_EVENTS]
}

function toView(channel: StoredPushChannel): PersonalPushChannelView {
  return {
    id: channel.id,
    name: channel.name,
    url: maskPushUrl(channel.url),
    events: channel.events,
    enabled: channel.enabled,
    createdAt: channel.createdAt,
    lastDeliveryAt: channel.lastDeliveryAt,
    lastError: channel.lastError,
    pendingCount: channel.pending.length,
    deliveries: [...channel.history].slice(-5).reverse().map(toDeliveryView),
  }
}

function toDeliveryView(entry: PersonalPushDeliveryLogEntry): Omit<PersonalPushDeliveryLogEntry, 'payload'> {
  return {
    id: entry.id,
    event: entry.event,
    dedupeKey: entry.dedupeKey,
    status: entry.status,
    attempts: entry.attempts,
    error: entry.error,
    at: entry.at,
  }
}

/**
 * 失败重试退避：5 分钟起步，每次翻倍，最长 6 小时。
 */
export function personalPushRetryDelayMs(attempts: number): number {
  const exponent = Math.min(8, Math.max(0, Math.floor(attempts) - 1))
  return Math.min(PERSONAL_PUSH_RETRY_MAX_MS, PERSONAL_PUSH_RETRY_BASE_MS * 2 ** exponent)
}

function parsePendingDelivery(item: unknown): PushPendingDelivery | null {
  if (!item || typeof item !== 'object') return null
  const record = item as Record<string, unknown>
  const id = typeof record.id === 'string' ? record.id : ''
  const event = typeof record.event === 'string' && (PERSONAL_PUSH_EVENTS as readonly string[]).includes(record.event)
    ? record.event as PersonalPushEvent
    : null
  const dedupeKey = typeof record.dedupeKey === 'string' ? record.dedupeKey : ''
  const payload = record.payload && typeof record.payload === 'object'
    ? record.payload as Record<string, unknown>
    : null
  if (!id || !event || !dedupeKey || !payload) return null
  return {
    id,
    event,
    dedupeKey,
    payload,
    attempts: typeof record.attempts === 'number' && Number.isFinite(record.attempts)
      ? Math.max(1, Math.floor(record.attempts))
      : 1,
    nextAttemptAt: typeof record.nextAttemptAt === 'string' ? record.nextAttemptAt : '',
    createdAt: typeof record.createdAt === 'string' ? record.createdAt : '',
    lastError: typeof record.lastError === 'string' ? record.lastError.slice(0, 300) : '',
  }
}

function parseDeliveryLogEntry(item: unknown): PersonalPushDeliveryLogEntry | null {
  if (!item || typeof item !== 'object') return null
  const record = item as Record<string, unknown>
  const id = typeof record.id === 'string' ? record.id : ''
  const event = typeof record.event === 'string' ? record.event : ''
  if (!id || !event) return null
  const parsedEntry: PersonalPushDeliveryLogEntry = {
    id,
    event,
    dedupeKey: typeof record.dedupeKey === 'string' ? record.dedupeKey : '',
    status: record.status === 'delivered' ? 'delivered' : 'failed',
    attempts: typeof record.attempts === 'number' && Number.isFinite(record.attempts)
      ? Math.max(1, Math.floor(record.attempts))
      : 1,
    error: typeof record.error === 'string' ? record.error.slice(0, 300) : '',
    at: typeof record.at === 'string' ? record.at : '',
  }
  if (record.payload && typeof record.payload === 'object' && !Array.isArray(record.payload)) {
    parsedEntry.payload = record.payload as Record<string, unknown>
  }
  return parsedEntry
}

export function parsePushChannels(raw: string | null | undefined): StoredPushChannel[] {
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const channels: StoredPushChannel[] = []
    for (const item of parsed.slice(-PERSONAL_PUSH_MAX_CHANNELS)) {
      if (!item || typeof item !== 'object') continue
      const record = item as Record<string, unknown>
      const id = typeof record.id === 'string' ? record.id : ''
      const url = typeof record.url === 'string' ? record.url : ''
      const secretEnc = typeof record.secretEnc === 'string' ? record.secretEnc : ''
      if (!id || !url || !secretEnc) continue
      channels.push({
        id,
        name: typeof record.name === 'string' ? record.name.slice(0, 120) : '推送通道',
        url,
        secretEnc,
        events: normalizePushEvents(record.events),
        enabled: record.enabled !== false,
        createdAt: typeof record.createdAt === 'string' ? record.createdAt : '',
        lastDeliveryAt: typeof record.lastDeliveryAt === 'string' ? record.lastDeliveryAt : '',
        lastError: typeof record.lastError === 'string' ? record.lastError.slice(0, 300) : '',
        sentKeys: Array.isArray(record.sentKeys)
          ? record.sentKeys.filter((key): key is string => typeof key === 'string').slice(-PERSONAL_PUSH_MAX_SENT_KEYS)
          : [],
        pending: Array.isArray(record.pending)
          ? record.pending
            .map(parsePendingDelivery)
            .filter((item): item is PushPendingDelivery => Boolean(item))
            .slice(-PERSONAL_PUSH_MAX_PENDING)
          : [],
        history: Array.isArray(record.history)
          ? record.history
            .map(parseDeliveryLogEntry)
            .filter((item): item is PersonalPushDeliveryLogEntry => Boolean(item))
            .slice(-PERSONAL_PUSH_MAX_HISTORY)
          : [],
      })
    }
    return channels
  } catch {
    return []
  }
}

function readSecret(secretEnc: string): string {
  try {
    return decryptApiKey(secretEnc)
  } catch {
    return ''
  }
}

export function signPersonalPushPayload(secret: string, body: string): string {
  return createHmac('sha256', secret).update(body, 'utf8').digest('hex')
}

export async function resolveAgentPushOwner(agentId: string): Promise<string | null> {
  try {
    const agent = await db.agent.findUnique({
      where: { id: agentId },
      select: { createdBy: true },
    })
    return agent?.createdBy || null
  } catch {
    return null
  }
}

async function loadPushChannels(userId: string): Promise<StoredPushChannel[]> {
  if (!userId) return []
  const pref = await db.userPreference.findUnique({
    where: { userId_key: { userId, key: PERSONAL_PUSH_PREF_KEY } },
    select: { value: true },
  })
  return parsePushChannels(pref?.value)
}

async function savePushChannels(userId: string, channels: StoredPushChannel[]): Promise<void> {
  await db.userPreference.upsert({
    where: { userId_key: { userId, key: PERSONAL_PUSH_PREF_KEY } },
    create: { userId, key: PERSONAL_PUSH_PREF_KEY, value: JSON.stringify(channels) },
    update: { value: JSON.stringify(channels) },
  })
}

export async function listPersonalPushChannels(userId: string): Promise<PersonalPushChannelView[]> {
  if (!userId) return []
  return (await loadPushChannels(userId)).map(toView)
}

export async function hasSubscribedPushChannel(
  userId: string,
  event: PersonalPushEvent
): Promise<boolean> {
  if (!userId) return false
  const channels = await loadPushChannels(userId)
  return channels.some((channel) => channel.enabled && channel.events.includes(event))
}

export async function createPersonalPushChannel(
  userId: string,
  input: { name?: string; url: string; events?: unknown }
): Promise<{ channel: PersonalPushChannelView; secret: string }> {
  if (!userId) throw new Error('缺少用户信息')
  const url = input.url.trim()
  if (!url) throw new Error('推送地址不能为空')
  if (url.length > 2048) throw new Error('推送地址过长')
  if (!isSSRFSafe(url)) throw new Error('推送地址不合法或指向内网地址')
  const channels = await loadPushChannels(userId)
  if (channels.length >= PERSONAL_PUSH_MAX_CHANNELS) {
    throw new Error(`最多配置 ${PERSONAL_PUSH_MAX_CHANNELS} 个推送通道`)
  }
  const secret = `pwhsec_${randomBytes(24).toString('hex')}`
  const channel: StoredPushChannel = {
    id: `push_${randomBytes(8).toString('hex')}`,
    name: typeof input.name === 'string' && input.name.trim()
      ? input.name.trim().slice(0, 120)
      : '主动推送',
    url,
    secretEnc: encryptApiKey(secret),
    events: normalizePushEvents(input.events),
    enabled: true,
    createdAt: new Date().toISOString(),
    lastDeliveryAt: '',
    lastError: '',
    sentKeys: [],
    pending: [],
    history: [],
  }
  await savePushChannels(userId, [...channels, channel].slice(-PERSONAL_PUSH_MAX_CHANNELS))
  return { channel: toView(channel), secret }
}

export async function updatePersonalPushChannel(
  userId: string,
  channelId: string,
  input: { name?: string; enabled?: boolean; events?: unknown }
): Promise<PersonalPushChannelView | null> {
  if (!userId) return null
  const channels = await loadPushChannels(userId)
  const target = channels.find((channel) => channel.id === channelId)
  if (!target) return null
  if (typeof input.name === 'string' && input.name.trim()) {
    target.name = input.name.trim().slice(0, 120)
  }
  if (typeof input.enabled === 'boolean') target.enabled = input.enabled
  if (input.events !== undefined) target.events = normalizePushEvents(input.events)
  await savePushChannels(userId, channels)
  return toView(target)
}

export async function deletePersonalPushChannel(userId: string, channelId: string): Promise<boolean> {
  if (!userId) return false
  const channels = await loadPushChannels(userId)
  const next = channels.filter((channel) => channel.id !== channelId)
  if (next.length === channels.length) return false
  await savePushChannels(userId, next)
  return true
}

async function deliverToChannel(
  channel: StoredPushChannel,
  event: string,
  payload: Record<string, unknown>,
  now: Date
): Promise<{ ok: boolean; error?: string; deliveryId: string }> {
  const secret = readSecret(channel.secretEnc)
  const deliveryId = `push_${randomBytes(8).toString('hex')}`
  if (!secret) return { ok: false, error: '通道密钥无效', deliveryId }
  if (!isSSRFSafe(channel.url)) return { ok: false, error: '推送地址不合法或指向内网地址', deliveryId }
  const body = JSON.stringify({
    id: deliveryId,
    event,
    sentAt: now.toISOString(),
    data: payload,
  })
  try {
    const response = await fetch(channel.url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'user-agent': 'T-agent-personal-push/1.0',
        'x-tagent-event': event,
        'x-tagent-delivery': deliveryId,
        'x-tagent-signature': `sha256=${signPersonalPushPayload(secret, body)}`,
      },
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(PERSONAL_PUSH_TIMEOUT_MS),
    })
    if (!response.ok) return { ok: false, error: `接收端返回 ${response.status}`, deliveryId }
    return { ok: true, deliveryId }
  } catch (error) {
    return { ok: false, error: (error as Error).message.slice(0, 300), deliveryId }
  }
}

async function dispatchToChannels(
  userId: string,
  channels: StoredPushChannel[],
  event: PersonalPushEvent,
  dedupeKey: string,
  body: Record<string, unknown>,
  now: Date
): Promise<PersonalPushDispatchResult> {
  const key = `${event}:${dedupeKey}`.slice(0, 200)
  let delivered = 0
  let failed = 0
  let skipped = 0
  let changed = false
  for (const channel of channels) {
    if (!channel.enabled || !channel.events.includes(event)) {
      skipped += 1
      continue
    }
    if (channel.sentKeys.includes(key)) {
      skipped += 1
      continue
    }
    if (channel.pending.some((item) => item.event === event && item.dedupeKey === dedupeKey)) {
      skipped += 1
      continue
    }
    const result = await deliverToChannel(channel, event, body, now)
    changed = true
    if (result.ok) {
      delivered += 1
      channel.lastDeliveryAt = now.toISOString()
      channel.lastError = ''
      channel.sentKeys = [...channel.sentKeys, key].slice(-PERSONAL_PUSH_MAX_SENT_KEYS)
      channel.history = [...channel.history, {
        id: result.deliveryId,
        event,
        dedupeKey,
        status: 'delivered' as const,
        attempts: 1,
        error: '',
        at: now.toISOString(),
        payload: body,
      }].slice(-PERSONAL_PUSH_MAX_HISTORY)
    } else {
      failed += 1
      const error = (result.error || '推送失败').slice(0, 300)
      channel.lastError = error
      channel.history = [...channel.history, {
        id: result.deliveryId,
        event,
        dedupeKey,
        status: 'failed' as const,
        attempts: 1,
        error,
        at: now.toISOString(),
        payload: body,
      }].slice(-PERSONAL_PUSH_MAX_HISTORY)
      channel.pending = [...channel.pending, {
        id: result.deliveryId,
        event,
        dedupeKey,
        payload: body,
        attempts: 1,
        nextAttemptAt: new Date(now.getTime() + personalPushRetryDelayMs(1)).toISOString(),
        createdAt: now.toISOString(),
        lastError: error,
      }].slice(-PERSONAL_PUSH_MAX_PENDING)
    }
  }
  if (changed) await savePushChannels(userId, channels).catch(() => {})
  return { delivered, failed, skipped }
}

/**
 * 把 Personal 事件主动推送到用户配置的外部通道：
 * 只在非免打扰时段发送、按 event+dedupeKey 幂等去重，失败不影响主流程。
 */
export async function dispatchPersonalPush(
  agentId: string,
  event: PersonalPushEvent,
  dedupeKey: string,
  payload: Record<string, unknown>,
  now = new Date()
): Promise<PersonalPushDispatchResult> {
  const empty = { delivered: 0, failed: 0, skipped: 0 }
  try {
    const userId = await resolveAgentPushOwner(agentId)
    if (!userId) return empty
    const channels = await loadPushChannels(userId)
    if (channels.length === 0) return empty
    const quietHours = await resolveAgentQuietHours(agentId).catch(() => null)
    if (quietHours && isQuietHours(now, quietHours)) {
      return { delivered: 0, failed: 0, skipped: channels.length }
    }
    return await dispatchToChannels(userId, channels, event, dedupeKey, { agentId, ...payload }, now)
  } catch {
    return empty
  }
}

/**
 * 平台级事件（如订阅到期、续费失败）直接推送到用户已配置的外部通道。
 * 不受单个智能体免打扰时段约束，按 event+dedupeKey 幂等去重，失败不影响主流程。
 */
export async function dispatchUserPush(
  userId: string,
  event: PersonalPushEvent,
  dedupeKey: string,
  payload: Record<string, unknown>,
  now = new Date()
): Promise<PersonalPushDispatchResult> {
  const empty = { delivered: 0, failed: 0, skipped: 0 }
  try {
    if (!userId) return empty
    const channels = await loadPushChannels(userId)
    if (channels.length === 0) return empty
    return await dispatchToChannels(userId, channels, event, dedupeKey, payload, now)
  } catch {
    return empty
  }
}

/**
 * 调度器重试入口：扫描持有推送通道的用户，重试到期且未超过最大次数的失败投递。
 * 通道暂停、免打扰时段内或尚未到下次重试时间的条目会保留在 pending 中。
 */
export async function retryPersonalPushes(
  now = new Date()
): Promise<{ users: number; retried: number; delivered: number }> {
  const rows = await db.userPreference.findMany({
    where: { key: PERSONAL_PUSH_PREF_KEY },
    select: { userId: true, value: true },
  }).catch(() => [] as Array<{ userId: string; value: string }>)
  let users = 0
  let retried = 0
  let delivered = 0
  for (const row of rows) {
    const channels = parsePushChannels(row.value)
    let touched = false
    for (const channel of channels) {
      if (!channel.enabled || channel.pending.length === 0) continue
      const remaining: PushPendingDelivery[] = []
      for (const item of channel.pending) {
        const due = item.nextAttemptAt ? new Date(item.nextAttemptAt).getTime() : 0
        if (Number.isFinite(due) && due > now.getTime()) {
          remaining.push(item)
          continue
        }
        const agentId = typeof item.payload.agentId === 'string' ? item.payload.agentId : ''
        if (agentId) {
          const quietHours = await resolveAgentQuietHours(agentId).catch(() => null)
          if (quietHours && isQuietHours(now, quietHours)) {
            remaining.push(item)
            continue
          }
        }
        const result = await deliverToChannel(channel, item.event, item.payload, now)
        retried += 1
        touched = true
        if (result.ok) {
          delivered += 1
          channel.lastDeliveryAt = now.toISOString()
          channel.lastError = ''
          channel.sentKeys = [
            ...channel.sentKeys,
            `${item.event}:${item.dedupeKey}`.slice(0, 200),
          ].slice(-PERSONAL_PUSH_MAX_SENT_KEYS)
          channel.history = [...channel.history, {
            id: result.deliveryId,
            event: item.event,
            dedupeKey: item.dedupeKey,
            status: 'delivered' as const,
            attempts: item.attempts + 1,
            error: '',
            at: now.toISOString(),
            payload: item.payload,
          }].slice(-PERSONAL_PUSH_MAX_HISTORY)
        } else {
          const attempts = item.attempts + 1
          const error = (result.error || '推送失败').slice(0, 300)
          channel.lastError = error
          channel.history = [...channel.history, {
            id: result.deliveryId,
            event: item.event,
            dedupeKey: item.dedupeKey,
            status: 'failed' as const,
            attempts,
            error,
            at: now.toISOString(),
            payload: item.payload,
          }].slice(-PERSONAL_PUSH_MAX_HISTORY)
          if (attempts < PERSONAL_PUSH_MAX_ATTEMPTS) {
            remaining.push({
              ...item,
              attempts,
              lastError: error,
              nextAttemptAt: new Date(now.getTime() + personalPushRetryDelayMs(attempts)).toISOString(),
            })
          }
        }
      }
      channel.pending = remaining.slice(-PERSONAL_PUSH_MAX_PENDING)
    }
    if (touched) {
      users += 1
      await savePushChannels(row.userId, channels).catch(() => {})
    }
  }
  return { users, retried, delivered }
}

export async function listChannelPushDeliveries(
  userId: string,
  channelId: string,
  options: { event?: string; limit?: number } = {}
): Promise<PersonalPushDeliveryView[]> {
  if (!userId) return []
  const channels = await loadPushChannels(userId)
  const channel = channels.find((item) => item.id === channelId)
  if (!channel) return []
  const limit = Math.min(50, Math.max(1, Math.floor(options.limit ?? 20)))
  const pendingKeys = new Set(
    channel.pending.map((item) => `${item.event}:${item.dedupeKey}`)
  )
  return [...channel.history]
    .filter((entry) => !options.event || entry.event === options.event)
    .slice(-limit)
    .reverse()
    .map((entry) => ({
      ...toDeliveryView(entry),
      retryable: entry.status === 'failed' && (
        Boolean(entry.payload) || pendingKeys.has(`${entry.event}:${entry.dedupeKey}`)
      ),
    }))
}

/**
 * 手动重发某条失败投递：允许绕过退避与免打扰立即重发（用户显式点击）。
 * 载荷优先取 pending 队列快照，其次取历史记录中的快照；成功后会清理同键待重试项。
 */
export async function retryPersonalPushDelivery(
  userId: string,
  channelId: string,
  deliveryId: string,
  now = new Date()
): Promise<PersonalPushRetryResult> {
  if (!userId) return { ok: false, reason: 'not_found' }
  const channels = await loadPushChannels(userId)
  const channel = channels.find((item) => item.id === channelId)
  if (!channel) return { ok: false, reason: 'not_found' }
  const pendingItem = channel.pending.find((item) => item.id === deliveryId)
  const entry = channel.history.find((item) => item.id === deliveryId)
  if (!pendingItem && !entry) return { ok: false, reason: 'not_found' }
  if (!pendingItem && entry?.status === 'delivered') return { ok: false, reason: 'already_delivered' }
  if (!channel.enabled) return { ok: false, reason: 'disabled' }
  const event = (pendingItem?.event || entry?.event || '') as PersonalPushEvent
  const dedupeKey = pendingItem?.dedupeKey || entry?.dedupeKey || ''
  const payload = pendingItem?.payload || entry?.payload
  if (!event || !dedupeKey || !payload) return { ok: false, reason: 'expired' }
  const attemptsBefore = pendingItem?.attempts ?? entry?.attempts ?? 1
  const result = await deliverToChannel(channel, event, payload, now)
  channel.pending = channel.pending.filter((item) => (
    !(item.event === event && item.dedupeKey === dedupeKey)
  ))
  if (result.ok) {
    channel.lastDeliveryAt = now.toISOString()
    channel.lastError = ''
    channel.sentKeys = [...new Set([
      ...channel.sentKeys,
      `${event}:${dedupeKey}`.slice(0, 200),
    ])].slice(-PERSONAL_PUSH_MAX_SENT_KEYS)
    channel.history = [...channel.history, {
      id: result.deliveryId,
      event,
      dedupeKey,
      status: 'delivered' as const,
      attempts: attemptsBefore + 1,
      error: '',
      at: now.toISOString(),
      payload,
    }].slice(-PERSONAL_PUSH_MAX_HISTORY)
    await savePushChannels(userId, channels)
    return { ok: true, delivered: true }
  }
  const attempts = attemptsBefore + 1
  const error = (result.error || '推送失败').slice(0, 300)
  channel.lastError = error
  channel.history = [...channel.history, {
    id: result.deliveryId,
    event,
    dedupeKey,
      status: 'failed' as const,
    attempts,
    error,
    at: now.toISOString(),
    payload,
  }].slice(-PERSONAL_PUSH_MAX_HISTORY)
  if (attempts < PERSONAL_PUSH_MAX_ATTEMPTS) {
    channel.pending = [...channel.pending, {
      id: result.deliveryId,
      event,
      dedupeKey,
      payload,
      attempts,
      nextAttemptAt: new Date(now.getTime() + personalPushRetryDelayMs(attempts)).toISOString(),
      createdAt: now.toISOString(),
      lastError: error,
    }].slice(-PERSONAL_PUSH_MAX_PENDING)
  }
  await savePushChannels(userId, channels)
  return { ok: true, delivered: false, error }
}

export async function sendPersonalPushTest(
  userId: string,
  channelId: string,
  now = new Date()
): Promise<{ ok: boolean; error?: string }> {
  if (!userId) return { ok: false, error: '缺少用户信息' }
  const channels = await loadPushChannels(userId)
  const channel = channels.find((item) => item.id === channelId)
  if (!channel) return { ok: false, error: '推送通道不存在' }
  const result = await deliverToChannel(channel, 'test', {
    agentId: '',
    test: true,
    message: '这是一条来自 T-agent 的测试推送',
  }, now)
  channel.lastDeliveryAt = now.toISOString()
  channel.lastError = result.ok ? '' : (result.error || '推送失败')
  const entry: PersonalPushDeliveryLogEntry = {
    id: result.deliveryId,
    event: 'test',
    dedupeKey: '',
    status: result.ok ? 'delivered' : 'failed',
    attempts: 1,
    error: result.ok ? '' : (result.error || '推送失败').slice(0, 300),
    at: now.toISOString(),
  }
  channel.history = [...channel.history, entry].slice(-PERSONAL_PUSH_MAX_HISTORY)
  await savePushChannels(userId, channels).catch(() => {})
  return result.ok ? { ok: true } : { ok: false, error: result.error || '推送失败' }
}
