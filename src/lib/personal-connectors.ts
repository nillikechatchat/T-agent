import { decryptApiKey, encryptApiKey, isSSRFSafe } from '@/lib/crypto'
import { db } from '@/lib/db'
import { McpEmailClient } from '@/lib/mcp-email-client'
import { upsertInboxItem } from '@/lib/personal-inbox'
import { recordConnectorSyncHistory } from '@/lib/personal-connector-history'

export const CONNECTOR_SYNC_INTERVAL_MS = 15 * 60_000
export const CONNECTOR_RETRY_MAX_MS = 6 * 60 * 60_000
export const CONNECTOR_TYPES = ['ical', 'email', 'mcp'] as const
export type ConnectorType = (typeof CONNECTOR_TYPES)[number]
export const DEFAULT_MCP_EMAIL_TOOL = 'list_messages'

/**
 * 同步失败后的指数退避：15 分钟起步，每次翻倍，最长 6 小时。
 */
export function connectorRetryDelayMs(failures: number): number {
  const exponent = Math.min(8, Math.max(0, Math.floor(failures) - 1))
  return Math.min(CONNECTOR_RETRY_MAX_MS, CONNECTOR_SYNC_INTERVAL_MS * 2 ** exponent)
}

export interface ICalEvent {
  uid: string
  title: string
  description: string
  location: string
  start: Date
  end: Date | null
  allDay: boolean
}

export interface EmailMessage {
  id: string
  subject: string
  from: string
  to: string
  date: Date | null
  snippet: string
  body: string
  unread: boolean
}

function unescapeICalText(value: string): string {
  return value
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim()
}

function parseICalDate(value: string): { date: Date; allDay: boolean } | null {
  const text = value.trim()
  const dateOnly = /^(\d{4})(\d{2})(\d{2})$/.exec(text)
  if (dateOnly) {
    const date = new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]), 0, 0, 0)
    return Number.isNaN(date.getTime()) ? null : { date, allDay: true }
  }
  const dateTime = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/.exec(text)
  if (!dateTime) return null
  const [, year, month, day, hour, minute, second, zulu] = dateTime
  const date = zulu
    ? new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second)))
    : new Date(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second))
  return Number.isNaN(date.getTime()) ? null : { date, allDay: false }
}

/**
 * 解析 iCalendar 中的 VEVENT。仅保留窗口内的事件，最多 100 条。
 * 无 TZID 或 Z 后缀的时间按服务器本地时间解释。
 */
export function parseICalendar(
  content: string,
  options: { now?: Date; horizonDays?: number; maxEvents?: number } = {}
): ICalEvent[] {
  const now = options.now ?? new Date()
  const horizonDays = Math.min(365, Math.max(1, Math.floor(options.horizonDays ?? 60)))
  const maxEvents = Math.min(500, Math.max(1, Math.floor(options.maxEvents ?? 100)))
  const lowerBound = now.getTime() - 86_400_000
  const upperBound = now.getTime() + horizonDays * 86_400_000
  const unfolded = content.replace(/\r?\n[ \t]/g, '')
  const lines = unfolded.split(/\r?\n/)

  const events: ICalEvent[] = []
  let current: Record<string, string> | null = null
  for (const line of lines) {
    if (/^BEGIN:VEVENT$/i.test(line)) {
      current = {}
      continue
    }
    if (/^END:VEVENT$/i.test(line)) {
      if (current) {
        const uid = current.UID || ''
        const title = current.SUMMARY || '日历事件'
        const start = parseICalDate(current.DTSTART || '')
        if (uid && start && start.date.getTime() >= lowerBound && start.date.getTime() <= upperBound) {
          const end = parseICalDate(current.DTEND || '')
          events.push({
            uid,
            title: unescapeICalText(title).slice(0, 300),
            description: unescapeICalText(current.DESCRIPTION || '').slice(0, 2000),
            location: unescapeICalText(current.LOCATION || '').slice(0, 300),
            start: start.date,
            end: end?.date ?? null,
            allDay: start.allDay,
          })
        }
      }
      current = null
      continue
    }
    if (!current) continue
    const separator = line.indexOf(':')
    if (separator <= 0) continue
    const rawName = line.slice(0, separator)
    const name = rawName.split(';')[0].toUpperCase()
    current[name] = line.slice(separator + 1)
  }
  return events
    .sort((left, right) => left.start.getTime() - right.start.getTime())
    .slice(0, maxEvents)
}

export async function createPersonalConnector(input: {
  agentId: string
  name: string
  url: string
  type?: ConnectorType
  token?: string
  refreshToken?: string
  tokenEndpoint?: string
  clientId?: string
  clientSecret?: string
  accessTokenExpiresIn?: number
  mcpTool?: string
}) {
  const type = input.type && CONNECTOR_TYPES.includes(input.type) ? input.type : 'ical'
  const name = input.name.trim().slice(0, 120)
  if (!name) throw new Error('连接器名称不能为空')
  if (!isSSRFSafe(input.url.trim())) {
    throw new Error('URL 不合法或指向内网地址')
  }
  const tokenEndpoint = typeof input.tokenEndpoint === 'string' ? input.tokenEndpoint.trim() : ''
  if (tokenEndpoint && !isSSRFSafe(tokenEndpoint)) {
    throw new Error('tokenEndpoint 不合法或指向内网地址')
  }
  const expiresIn = typeof input.accessTokenExpiresIn === 'number' && Number.isFinite(input.accessTokenExpiresIn)
    ? Math.min(86_400 * 30, Math.max(60, Math.floor(input.accessTokenExpiresIn)))
    : 0
  return db.personalConnector.create({
    data: {
      agentId: input.agentId,
      type,
      name,
      configEnc: encryptApiKey(JSON.stringify({
        url: input.url.trim(),
        token: typeof input.token === 'string' ? input.token.trim() : '',
        ...(typeof input.refreshToken === 'string' && input.refreshToken.trim()
          ? { refreshToken: input.refreshToken.trim() }
          : {}),
        ...(tokenEndpoint ? { tokenEndpoint } : {}),
        ...(typeof input.clientId === 'string' && input.clientId.trim()
          ? { clientId: input.clientId.trim() }
          : {}),
        ...(typeof input.clientSecret === 'string' && input.clientSecret.trim()
          ? { clientSecret: input.clientSecret.trim() }
          : {}),
        ...(expiresIn > 0 ? { expiresAt: new Date(Date.now() + expiresIn * 1000).toISOString() } : {}),
        ...(type === 'mcp'
          ? { mcpTool: (typeof input.mcpTool === 'string' ? input.mcpTool.trim() : '').slice(0, 120) || DEFAULT_MCP_EMAIL_TOOL }
          : {}),
      })),
    },
    select: { id: true, agentId: true, type: true, name: true, enabled: true, status: true, lastSyncAt: true, lastError: true },
  })
}

export async function listPersonalConnectors(agentId: string) {
  const connectors = await db.personalConnector.findMany({
    where: { agentId },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true, agentId: true, type: true, name: true, enabled: true,
      status: true, lastSyncAt: true, lastError: true, configEnc: true,
    },
  })
  return connectors.map((connector) => {
    const config = readConfig(connector.configEnc)
    return {
      id: connector.id,
      agentId: connector.agentId,
      type: connector.type,
      name: connector.name,
      enabled: connector.enabled,
      status: connector.status,
      lastSyncAt: connector.lastSyncAt,
      lastError: connector.lastError,
      authMode: config.refreshToken && config.tokenEndpoint ? 'oauth_refresh' as const : 'static_token' as const,
      tokenExpiresAt: config.expiresAt || '',
      nextRetryAt: config.nextRetryAt || '',
    }
  })
}

export async function updatePersonalConnector(
  agentId: string,
  connectorId: string,
  input: { name?: string; enabled?: boolean }
) {
  const existing = await db.personalConnector.findFirst({ where: { id: connectorId, agentId } })
  if (!existing) return null
  return db.personalConnector.update({
    where: { id: connectorId },
    data: {
      ...(typeof input.name === 'string' && input.name.trim() ? { name: input.name.trim().slice(0, 120) } : {}),
      ...(typeof input.enabled === 'boolean' ? { enabled: input.enabled } : {}),
    },
    select: { id: true, agentId: true, type: true, name: true, enabled: true, status: true, lastSyncAt: true, lastError: true },
  })
}

export async function deletePersonalConnector(agentId: string, connectorId: string) {
  const existing = await db.personalConnector.findFirst({ where: { id: connectorId, agentId } })
  if (!existing) return false
  await db.personalConnector.delete({ where: { id: connectorId } })
  return true
}

export interface ConnectorConfig {
  url: string
  token: string
  refreshToken: string
  tokenEndpoint: string
  clientId: string
  clientSecret: string
  expiresAt: string
  mcpTool: string
  cursor: string
  syncFailures: number
  nextRetryAt: string
}

function readConfig(configEnc: string | null | undefined): ConnectorConfig {
  try {
    const parsed = JSON.parse(decryptApiKey(configEnc || '')) as Record<string, unknown>
    return {
      url: typeof parsed.url === 'string' ? parsed.url : '',
      token: typeof parsed.token === 'string' ? parsed.token : '',
      refreshToken: typeof parsed.refreshToken === 'string' ? parsed.refreshToken : '',
      tokenEndpoint: typeof parsed.tokenEndpoint === 'string' ? parsed.tokenEndpoint : '',
      clientId: typeof parsed.clientId === 'string' ? parsed.clientId : '',
      clientSecret: typeof parsed.clientSecret === 'string' ? parsed.clientSecret : '',
      expiresAt: typeof parsed.expiresAt === 'string' ? parsed.expiresAt : '',
      mcpTool: typeof parsed.mcpTool === 'string' ? parsed.mcpTool : '',
      cursor: typeof parsed.cursor === 'string' ? parsed.cursor : '',
      syncFailures: typeof parsed.syncFailures === 'number' && Number.isFinite(parsed.syncFailures)
        ? Math.max(0, Math.floor(parsed.syncFailures))
        : 0,
      nextRetryAt: typeof parsed.nextRetryAt === 'string' ? parsed.nextRetryAt : '',
    }
  } catch {
    return {
      url: '', token: '', refreshToken: '', tokenEndpoint: '',
      clientId: '', clientSecret: '', expiresAt: '', mcpTool: '',
      cursor: '', syncFailures: 0, nextRetryAt: '',
    }
  }
}

function withFailureBackoff(config: ConnectorConfig, now: Date): ConnectorConfig {
  const syncFailures = Math.min(50, config.syncFailures + 1)
  return {
    ...config,
    syncFailures,
    nextRetryAt: new Date(now.getTime() + connectorRetryDelayMs(syncFailures)).toISOString(),
  }
}

export function needsTokenRefresh(config: ConnectorConfig, now = new Date()): boolean {
  if (!config.refreshToken || !config.tokenEndpoint) return false
  if (!config.expiresAt) return false
  const expiresAt = new Date(config.expiresAt).getTime()
  if (!Number.isFinite(expiresAt)) return false
  return now.getTime() >= expiresAt - 120_000
}

/**
 * 用 refresh_token 换取新的 access token，返回更新后的配置。
 * 只更新 token/expiresAt（以及提供时更新的 refreshToken），其余配置保持不变。
 */
export async function refreshConnectorAccessToken(
  config: ConnectorConfig,
  now = new Date()
): Promise<ConnectorConfig> {
  if (!config.refreshToken || !config.tokenEndpoint) {
    throw new Error('连接器未配置 refresh_token 或 tokenEndpoint')
  }
  if (!isSSRFSafe(config.tokenEndpoint)) {
    throw new Error('tokenEndpoint 指向内网地址')
  }
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: config.refreshToken,
    ...(config.clientId ? { client_id: config.clientId } : {}),
    ...(config.clientSecret ? { client_secret: config.clientSecret } : {}),
  })
  const response = await fetch(config.tokenEndpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      accept: 'application/json',
    },
    body: body.toString(),
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
  })
  if (!response.ok) {
    throw new Error(`tokenEndpoint 返回 ${response.status}`)
  }
  const text = await response.text()
  if (text.length > 200_000) throw new Error('token 响应过大')
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error('tokenEndpoint 返回的不是合法 JSON')
  }
  const record = parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : {}
  const accessToken = typeof record.access_token === 'string' ? record.access_token.trim() : ''
  if (!accessToken) throw new Error('tokenEndpoint 未返回 access_token')
  const expiresIn = typeof record.expires_in === 'number' && Number.isFinite(record.expires_in)
    ? Math.min(86_400 * 30, Math.max(60, Math.floor(record.expires_in)))
    : 3600
  const nextRefreshToken = typeof record.refresh_token === 'string' && record.refresh_token.trim()
    ? record.refresh_token.trim()
    : config.refreshToken
  return {
    ...config,
    token: accessToken,
    refreshToken: nextRefreshToken,
    expiresAt: new Date(now.getTime() + expiresIn * 1000).toISOString(),
  }
}

/**
 * 解析邮件源返回的 JSON。支持数组或 { messages: [...] }。
 * 缺少 id 的邮件会被丢弃，避免重复同步时无法去重。
 */
export function parseEmailFeed(
  content: string,
  options: { maxMessages?: number } = {}
): EmailMessage[] {
  const maxMessages = Math.min(200, Math.max(1, Math.floor(options.maxMessages ?? 50)))
  let parsed: unknown
  try {
    parsed = JSON.parse(content)
  } catch {
    throw new Error('邮件源返回的不是合法 JSON')
  }
  const raw = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { messages?: unknown }).messages)
      ? (parsed as { messages: unknown[] }).messages
      : []
  const messages: EmailMessage[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const record = item as Record<string, unknown>
    const id = typeof record.id === 'string' ? record.id.trim().slice(0, 200) : ''
    if (!id) continue
    const subject = typeof record.subject === 'string' && record.subject.trim()
      ? record.subject.trim()
      : '（无主题邮件）'
    const dateValue = typeof record.date === 'string' ? record.date : ''
    const date = dateValue ? new Date(dateValue) : null
    messages.push({
      id,
      subject: subject.slice(0, 300),
      from: typeof record.from === 'string' ? record.from.slice(0, 300) : '',
      to: typeof record.to === 'string' ? record.to.slice(0, 300) : '',
      date: date && !Number.isNaN(date.getTime()) ? date : null,
      snippet: typeof record.snippet === 'string' ? record.snippet.slice(0, 2000) : '',
      body: typeof record.body === 'string' ? record.body.slice(0, 20000) : '',
      unread: record.unread === true,
    })
    if (messages.length >= maxMessages) break
  }
  return messages
}

async function importEmailMessages(
  connector: { id: string; agentId: string; name: string },
  messages: EmailMessage[],
  now: Date
) {
  let imported = 0
  for (const message of messages) {
    try {
      await upsertInboxItem({
        agentId: connector.agentId,
        source: 'email',
        externalId: `${connector.id}:${message.id}`,
        kind: 'message',
        title: message.subject,
        summary: message.snippet,
        content: message.body,
        sender: message.from,
        priority: message.unread ? 'high' : 'medium',
        occurredAt: message.date,
        metadata: {
          connectorId: connector.id,
          connectorName: connector.name,
          to: message.to,
          unread: message.unread,
          syncedAt: now.toISOString(),
        },
      })
      imported++
    } catch {
      // 跳过单条坏邮件，不让整个同步失败
    }
  }
  return imported
}

async function syncEmailConnector(
  connector: { id: string; agentId: string; name: string },
  url: string,
  token: string,
  now: Date
) {
  const response = await fetch(url, {
    headers: {
      accept: 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
  })
  if (!response.ok) throw new Error(`邮件源返回 ${response.status}`)
  const text = await response.text()
  if (text.length > 2_000_000) throw new Error('邮件内容过大')
  return importEmailMessages(connector, parseEmailFeed(text), now)
}

/**
 * 通过 MCP 工具拉取邮箱变更：工具返回的文本需为邮件 JSON（数组或 { messages: [...] }）。
 * 配置里保存最近一封邮件的时间作为游标，下次同步以 since 参数做增量拉取。
 */
async function syncMcpEmailConnector(
  connector: { id: string; agentId: string; name: string },
  config: ConnectorConfig,
  now: Date
) {
  const tool = config.mcpTool || DEFAULT_MCP_EMAIL_TOOL
  const client = new McpEmailClient({ url: config.url, token: config.token })
  try {
    const args = config.cursor ? { since: config.cursor } : {}
    const text = await client.callTool(tool, args)
    const messages = parseEmailFeed(text)
    const imported = await importEmailMessages(connector, messages, now)
    const previousCursorMs = config.cursor ? new Date(config.cursor).getTime() : 0
    let latestMs = Number.isFinite(previousCursorMs) ? previousCursorMs : 0
    for (const message of messages) {
      const time = message.date?.getTime() ?? 0
      if (Number.isFinite(time) && time > latestMs) latestMs = time
    }
    const cursor = latestMs > 0 ? new Date(latestMs).toISOString() : config.cursor
    return { imported, cursor }
  } finally {
    await client.close()
  }
}

export async function syncPersonalConnector(connectorId: string, now = new Date()) {
  const connector = await db.personalConnector.findUnique({ where: { id: connectorId } })
  if (!connector || !connector.enabled) return { status: 'skipped' as const, imported: 0 }
  if (connector.type !== 'ical' && connector.type !== 'email' && connector.type !== 'mcp') {
    return { status: 'unsupported' as const, imported: 0 }
  }
  let config = readConfig(connector.configEnc)
  const { url } = config
  if (!url || !isSSRFSafe(url)) {
    await db.personalConnector.update({
      where: { id: connector.id },
      data: { status: 'error', lastError: '连接配置无效或 URL 指向内网地址' },
    }).catch(() => {})
    await recordSyncHistory(
      connector,
      { status: 'error', imported: 0, error: '连接配置无效或 URL 指向内网地址' },
      now
    )
    return { status: 'error' as const, imported: 0, error: '连接配置无效或 URL 指向内网地址' }
  }
  await db.personalConnector.update({ where: { id: connector.id }, data: { status: 'syncing', lastError: '' } }).catch(() => {})
  try {
    if (needsTokenRefresh(config, now)) {
      config = await refreshConnectorAccessToken(config, now)
      await db.personalConnector.update({
        where: { id: connector.id },
        data: { configEnc: encryptApiKey(JSON.stringify(config)) },
      })
    }
    if (connector.type === 'email') {
      const imported = await syncEmailConnector(connector, config.url, config.token, now)
      await db.personalConnector.update({
        where: { id: connector.id },
        data: { status: 'idle', lastSyncAt: now, lastError: '' },
      })
      if (config.syncFailures > 0 || config.nextRetryAt) {
        await db.personalConnector.update({
          where: { id: connector.id },
          data: { configEnc: encryptApiKey(JSON.stringify({ ...config, syncFailures: 0, nextRetryAt: '' })) },
        }).catch(() => {})
      }
      await recordSyncHistory(connector, { status: 'ok', imported }, now)
      return { status: 'ok' as const, imported }
    }
    if (connector.type === 'mcp') {
      const { imported, cursor } = await syncMcpEmailConnector(connector, config, now)
      const configChanged = cursor !== config.cursor || config.syncFailures > 0 || Boolean(config.nextRetryAt)
      const nextConfig: ConnectorConfig = { ...config, cursor, syncFailures: 0, nextRetryAt: '' }
      await db.personalConnector.update({
        where: { id: connector.id },
        data: {
          status: 'idle',
          lastSyncAt: now,
          lastError: '',
          ...(configChanged ? { configEnc: encryptApiKey(JSON.stringify(nextConfig)) } : {}),
        },
      })
      await recordSyncHistory(connector, { status: 'ok', imported }, now)
      return { status: 'ok' as const, imported }
    }
    const response = await fetch(url, {
      headers: { accept: 'text/calendar,text/plain;q=0.9,*/*;q=0.5' },
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    })
    if (!response.ok) throw new Error(`日历服务器返回 ${response.status}`)
    const text = await response.text()
    if (text.length > 2_000_000) throw new Error('日历内容过大')
    const events = parseICalendar(text, { now })
    let imported = 0
    for (const event of events) {
      try {
        await upsertInboxItem({
          agentId: connector.agentId,
          source: 'calendar',
          externalId: `${connector.id}:${event.uid}`,
          kind: 'event',
          title: event.title,
          summary: [event.description, event.location].filter(Boolean).join(' · ').slice(0, 2000),
          content: event.description,
          sender: connector.name,
          priority: 'medium',
          occurredAt: event.start,
          dueAt: event.start,
          metadata: {
            connectorId: connector.id,
            connectorName: connector.name,
            allDay: event.allDay,
            endsAt: event.end?.toISOString() || null,
            location: event.location,
          },
        })
        imported++
      } catch {
        // 跳过单条坏事件，不让整个日历同步失败
      }
    }
    await db.personalConnector.update({
      where: { id: connector.id },
      data: { status: 'idle', lastSyncAt: now, lastError: '' },
    })
    if (config.syncFailures > 0 || config.nextRetryAt) {
      await db.personalConnector.update({
        where: { id: connector.id },
        data: { configEnc: encryptApiKey(JSON.stringify({ ...config, syncFailures: 0, nextRetryAt: '' })) },
      }).catch(() => {})
    }
    await recordSyncHistory(connector, { status: 'ok', imported }, now)
    return { status: 'ok' as const, imported }
  } catch (error) {
    const message = (error as Error).message.slice(0, 500)
    const failedConfig = withFailureBackoff(config, now)
    await db.personalConnector.update({
      where: { id: connector.id },
      data: {
        status: 'error',
        lastSyncAt: now,
        lastError: message,
        configEnc: encryptApiKey(JSON.stringify(failedConfig)),
      },
    }).catch(() => {})
    await recordSyncHistory(connector, { status: 'error', imported: 0, error: message }, now)
    return { status: 'error' as const, imported: 0, error: message }
  }
}

/**
 * 把最近一次同步结果写入用户级历史（扣留异常，不影响同步返回）。
 */
async function recordSyncHistory(
  connector: { id: string; agentId: string; name: string; type: string },
  result: { status: string; imported?: number; error?: string },
  at: Date
) {
  try {
    const agent = await db.agent.findUnique({
      where: { id: connector.agentId },
      select: { createdBy: true },
    })
    if (!agent?.createdBy) return
    await recordConnectorSyncHistory(agent.createdBy, {
      agentId: connector.agentId,
      connectorId: connector.id,
      connectorName: connector.name,
      connectorType: connector.type,
      status: result.status,
      imported: result.imported ?? 0,
      error: result.error ?? '',
      at: at.toISOString(),
    })
  } catch {
    // 历史记录失败不影响同步结果
  }
}

export async function syncDuePersonalConnectors(now = new Date()) {
  const due = await db.personalConnector.findMany({
    where: {
      enabled: true,
      type: { in: [...CONNECTOR_TYPES] },
      OR: [
        { lastSyncAt: null },
        { lastSyncAt: { lte: new Date(now.getTime() - CONNECTOR_SYNC_INTERVAL_MS) } },
      ],
    },
    orderBy: { lastSyncAt: 'asc' },
    select: { id: true, configEnc: true },
    take: 20,
  })
  const results: Array<{ connectorId: string; status: string; imported?: number; error?: string }> = []
  for (const connector of due) {
    if (results.length >= 5) break
    const config = readConfig(connector.configEnc)
    if (config.nextRetryAt) {
      const retryAt = new Date(config.nextRetryAt).getTime()
      if (Number.isFinite(retryAt) && retryAt > now.getTime()) continue
    }
    const result = await syncPersonalConnector(connector.id, now)
    results.push({ connectorId: connector.id, ...result })
  }
  return results
}
