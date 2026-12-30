import { decryptApiKey, encryptApiKey, isSSRFSafe } from '@/lib/crypto'
import { db } from '@/lib/db'
import { upsertInboxItem } from '@/lib/personal-inbox'

export const CONNECTOR_SYNC_INTERVAL_MS = 15 * 60_000
export const CONNECTOR_TYPES = ['ical'] as const
export type ConnectorType = (typeof CONNECTOR_TYPES)[number]

export interface ICalEvent {
  uid: string
  title: string
  description: string
  location: string
  start: Date
  end: Date | null
  allDay: boolean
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
}) {
  const type = input.type && CONNECTOR_TYPES.includes(input.type) ? input.type : 'ical'
  const name = input.name.trim().slice(0, 120)
  if (!name) throw new Error('连接器名称不能为空')
  if (!isSSRFSafe(input.url.trim())) {
    throw new Error('URL 不合法或指向内网地址')
  }
  return db.personalConnector.create({
    data: {
      agentId: input.agentId,
      type,
      name,
      configEnc: encryptApiKey(JSON.stringify({ url: input.url.trim() })),
    },
    select: { id: true, agentId: true, type: true, name: true, enabled: true, status: true, lastSyncAt: true, lastError: true },
  })
}

export async function listPersonalConnectors(agentId: string) {
  return db.personalConnector.findMany({
    where: { agentId },
    orderBy: { createdAt: 'desc' },
    select: { id: true, agentId: true, type: true, name: true, enabled: true, status: true, lastSyncAt: true, lastError: true },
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

function readConfig(configEnc: string): { url: string } {
  try {
    const parsed = JSON.parse(decryptApiKey(configEnc)) as { url?: unknown }
    return { url: typeof parsed.url === 'string' ? parsed.url : '' }
  } catch {
    return { url: '' }
  }
}

export async function syncPersonalConnector(connectorId: string, now = new Date()) {
  const connector = await db.personalConnector.findUnique({ where: { id: connectorId } })
  if (!connector || !connector.enabled) return { status: 'skipped' as const, imported: 0 }
  if (connector.type !== 'ical') return { status: 'unsupported' as const, imported: 0 }
  const { url } = readConfig(connector.configEnc)
  if (!url || !isSSRFSafe(url)) {
    await db.personalConnector.update({
      where: { id: connector.id },
      data: { status: 'error', lastError: '连接配置无效或 URL 指向内网地址' },
    }).catch(() => {})
    return { status: 'error' as const, imported: 0, error: '连接配置无效或 URL 指向内网地址' }
  }
  await db.personalConnector.update({ where: { id: connector.id }, data: { status: 'syncing', lastError: '' } }).catch(() => {})
  try {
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
    return { status: 'ok' as const, imported }
  } catch (error) {
    const message = (error as Error).message.slice(0, 500)
    await db.personalConnector.update({
      where: { id: connector.id },
      data: { status: 'error', lastSyncAt: now, lastError: message },
    }).catch(() => {})
    return { status: 'error' as const, imported: 0, error: message }
  }
}

export async function syncDuePersonalConnectors(now = new Date()) {
  const due = await db.personalConnector.findMany({
    where: {
      enabled: true,
      type: 'ical',
      OR: [
        { lastSyncAt: null },
        { lastSyncAt: { lte: new Date(now.getTime() - CONNECTOR_SYNC_INTERVAL_MS) } },
      ],
    },
    orderBy: { lastSyncAt: 'asc' },
    select: { id: true },
    take: 5,
  })
  const results: Array<{ connectorId: string; status: string; imported?: number; error?: string }> = []
  for (const connector of due) {
    const result = await syncPersonalConnector(connector.id, now)
    results.push({ connectorId: connector.id, ...result })
  }
  return results
}
