import { db } from '@/lib/db'

export const CONNECTOR_HISTORY_PREF_KEY = 'personal.connectorSyncHistory'
export const CONNECTOR_HISTORY_ARCHIVE_PREF_KEY = 'personal.connectorSyncHistoryArchive'
export const CONNECTOR_HISTORY_LIMIT = 200
export const CONNECTOR_HISTORY_RETENTION_DAYS = 30
export const CONNECTOR_HISTORY_ARCHIVE_PER_CONNECTOR = 30
export const CONNECTOR_HISTORY_ARCHIVE_LIMIT = 300

export interface ConnectorSyncHistoryEntry {
  agentId: string
  connectorId: string
  connectorName: string
  connectorType: string
  status: string
  imported: number
  error: string
  at: string
}

function parseConnectorSyncHistoryRecord(item: unknown): ConnectorSyncHistoryEntry | null {
  if (!item || typeof item !== 'object') return null
  const record = item as Record<string, unknown>
  const connectorId = typeof record.connectorId === 'string' ? record.connectorId : ''
  const agentId = typeof record.agentId === 'string' ? record.agentId : ''
  const at = typeof record.at === 'string' && Number.isFinite(new Date(record.at).getTime())
    ? record.at
    : ''
  if (!connectorId || !agentId || !at) return null
  return {
    agentId,
    connectorId,
    connectorName: typeof record.connectorName === 'string' ? record.connectorName.slice(0, 120) : '',
    connectorType: typeof record.connectorType === 'string' ? record.connectorType : 'ical',
    status: typeof record.status === 'string' ? record.status : 'error',
    imported: typeof record.imported === 'number' && Number.isFinite(record.imported)
      ? Math.max(0, Math.floor(record.imported))
      : 0,
    error: typeof record.error === 'string' ? record.error.slice(0, 500) : '',
    at,
  }
}

export function parseConnectorSyncHistory(
  raw: string | null | undefined,
  maxEntries = CONNECTOR_HISTORY_LIMIT
): ConnectorSyncHistoryEntry[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const take = Math.max(1, Math.floor(maxEntries))
    const entries: ConnectorSyncHistoryEntry[] = []
    for (const item of parsed.slice(-take)) {
      const entry = parseConnectorSyncHistoryRecord(item)
      if (entry) entries.push(entry)
    }
    return entries
  } catch {
    return []
  }
}

/**
 * 按保留窗口拆分活跃与过期记录，超限溢出的旧记录也会进入过期集合。
 */
function splitConnectorSyncHistory(
  entries: ConnectorSyncHistoryEntry[],
  now: Date
): { active: ConnectorSyncHistoryEntry[]; archived: ConnectorSyncHistoryEntry[] } {
  const cutoff = now.getTime() - CONNECTOR_HISTORY_RETENTION_DAYS * 86_400_000
  const withinWindow: ConnectorSyncHistoryEntry[] = []
  const archived: ConnectorSyncHistoryEntry[] = []
  for (const entry of entries) {
    if (new Date(entry.at).getTime() < cutoff) archived.push(entry)
    else withinWindow.push(entry)
  }
  const overflow = withinWindow.slice(0, Math.max(0, withinWindow.length - CONNECTOR_HISTORY_LIMIT))
  return {
    active: withinWindow.slice(-CONNECTOR_HISTORY_LIMIT),
    archived: [...archived, ...overflow],
  }
}

/**
 * 归档按连接器分别保留最近 30 条，全局上限 300 条；重复归档会按键去重。
 */
function mergeConnectorSyncArchive(
  existing: ConnectorSyncHistoryEntry[],
  incoming: ConnectorSyncHistoryEntry[]
): ConnectorSyncHistoryEntry[] {
  const deduped = new Map<string, ConnectorSyncHistoryEntry>()
  for (const entry of [...existing, ...incoming]) {
    deduped.set(
      `${entry.agentId}\u0000${entry.connectorId}\u0000${entry.at}\u0000${entry.status}\u0000${entry.imported}`,
      entry
    )
  }
  const byConnector = new Map<string, ConnectorSyncHistoryEntry[]>()
  for (const entry of deduped.values()) {
    const list = byConnector.get(entry.connectorId) ?? []
    list.push(entry)
    byConnector.set(entry.connectorId, list)
  }
  const kept: ConnectorSyncHistoryEntry[] = []
  for (const list of byConnector.values()) {
    kept.push(
      ...list
        .sort((left, right) => left.at.localeCompare(right.at))
        .slice(-CONNECTOR_HISTORY_ARCHIVE_PER_CONNECTOR)
    )
  }
  return kept
    .sort((left, right) => left.at.localeCompare(right.at))
    .slice(-CONNECTOR_HISTORY_ARCHIVE_LIMIT)
}

/**
 * 追加一条连接器同步记录：活跃历史最多 200 条且只保留最近 30 天，
 * 过期与溢出条目会按连接器归档，归档写入失败不影响活跃历史。
 * 单次同步失败不应阻塞写入，调用方负责容错。
 */
export async function recordConnectorSyncHistory(
  userId: string,
  entry: ConnectorSyncHistoryEntry,
  now = new Date()
): Promise<void> {
  if (!userId) return
  const [pref, archivePref] = await Promise.all([
    db.userPreference.findUnique({
      where: { userId_key: { userId, key: CONNECTOR_HISTORY_PREF_KEY } },
      select: { value: true },
    }),
    db.userPreference.findUnique({
      where: { userId_key: { userId, key: CONNECTOR_HISTORY_ARCHIVE_PREF_KEY } },
      select: { value: true },
    }).catch(() => null),
  ])
  const existing = parseConnectorSyncHistory(pref?.value)
  const { active, archived } = splitConnectorSyncHistory([...existing, entry], now)
  await db.userPreference.upsert({
    where: { userId_key: { userId, key: CONNECTOR_HISTORY_PREF_KEY } },
    create: { userId, key: CONNECTOR_HISTORY_PREF_KEY, value: JSON.stringify(active) },
    update: { value: JSON.stringify(active) },
  })
  if (archived.length > 0) {
    const merged = mergeConnectorSyncArchive(
      parseConnectorSyncHistory(archivePref?.value, CONNECTOR_HISTORY_ARCHIVE_LIMIT),
      archived
    )
    await db.userPreference.upsert({
      where: { userId_key: { userId, key: CONNECTOR_HISTORY_ARCHIVE_PREF_KEY } },
      create: { userId, key: CONNECTOR_HISTORY_ARCHIVE_PREF_KEY, value: JSON.stringify(merged) },
      update: { value: JSON.stringify(merged) },
    }).catch(() => {})
  }
}

export async function listConnectorSyncHistory(
  userId: string,
  agentId: string,
  options: { connectorId?: string; limit?: number; now?: Date } = {}
): Promise<ConnectorSyncHistoryEntry[]> {
  if (!userId) return []
  const limit = Math.min(100, Math.max(1, Math.floor(options.limit ?? 20)))
  const now = options.now ?? new Date()
  const pref = await db.userPreference.findUnique({
    where: { userId_key: { userId, key: CONNECTOR_HISTORY_PREF_KEY } },
    select: { value: true },
  })
  return splitConnectorSyncHistory(parseConnectorSyncHistory(pref?.value), now).active
    .filter((entry) => (
      entry.agentId === agentId
      && (!options.connectorId || entry.connectorId === options.connectorId)
    ))
    .sort((left, right) => right.at.localeCompare(left.at))
    .slice(0, limit)
}

export async function listConnectorSyncHistoryArchive(
  userId: string,
  agentId: string,
  options: { connectorId?: string; limit?: number } = {}
): Promise<ConnectorSyncHistoryEntry[]> {
  if (!userId) return []
  const limit = Math.min(100, Math.max(1, Math.floor(options.limit ?? 20)))
  const pref = await db.userPreference.findUnique({
    where: { userId_key: { userId, key: CONNECTOR_HISTORY_ARCHIVE_PREF_KEY } },
    select: { value: true },
  })
  return parseConnectorSyncHistory(pref?.value, CONNECTOR_HISTORY_ARCHIVE_LIMIT)
    .filter((entry) => (
      entry.agentId === agentId
      && (!options.connectorId || entry.connectorId === options.connectorId)
    ))
    .sort((left, right) => right.at.localeCompare(left.at))
    .slice(0, limit)
}

export async function resolveAgentConnectorSyncHistory(
  agentId: string,
  options: { connectorId?: string; limit?: number; now?: Date } = {}
): Promise<ConnectorSyncHistoryEntry[]> {
  try {
    const agent = await db.agent.findUnique({
      where: { id: agentId },
      select: { createdBy: true },
    })
    if (!agent?.createdBy) return []
    return listConnectorSyncHistory(agent.createdBy, agentId, options)
  } catch {
    return []
  }
}

export async function resolveAgentConnectorSyncHistoryArchive(
  agentId: string,
  options: { connectorId?: string; limit?: number } = {}
): Promise<ConnectorSyncHistoryEntry[]> {
  try {
    const agent = await db.agent.findUnique({
      where: { id: agentId },
      select: { createdBy: true },
    })
    if (!agent?.createdBy) return []
    return listConnectorSyncHistoryArchive(agent.createdBy, agentId, options)
  } catch {
    return []
  }
}

/**
 * 调度器清理入口：遍历持有同步历史的用户，把过期与溢出条目移入按连接器归档。
 * 历史自身的读写路径已做惰性裁剪，这里用于用户长期不再同步/查看时的兜底清理。
 */
export async function pruneConnectorSyncHistory(
  now = new Date()
): Promise<{ users: number; archived: number }> {
  const rows = await db.userPreference.findMany({
    where: { key: { in: [CONNECTOR_HISTORY_PREF_KEY, CONNECTOR_HISTORY_ARCHIVE_PREF_KEY] } },
    select: { userId: true, key: true, value: true },
  })
  const byUser = new Map<string, { history: string | null; archive: string | null }>()
  for (const row of rows) {
    const bucket = byUser.get(row.userId) ?? { history: null, archive: null }
    if (row.key === CONNECTOR_HISTORY_PREF_KEY) bucket.history = row.value
    if (row.key === CONNECTOR_HISTORY_ARCHIVE_PREF_KEY) bucket.archive = row.value
    byUser.set(row.userId, bucket)
  }
  let users = 0
  let archivedCount = 0
  for (const [userId, bucket] of byUser) {
    if (!bucket.history) continue
    const { active, archived } = splitConnectorSyncHistory(
      parseConnectorSyncHistory(bucket.history),
      now
    )
    if (archived.length === 0) continue
    await db.userPreference.upsert({
      where: { userId_key: { userId, key: CONNECTOR_HISTORY_PREF_KEY } },
      create: { userId, key: CONNECTOR_HISTORY_PREF_KEY, value: JSON.stringify(active) },
      update: { value: JSON.stringify(active) },
    }).catch(() => {})
    const merged = mergeConnectorSyncArchive(
      parseConnectorSyncHistory(bucket.archive, CONNECTOR_HISTORY_ARCHIVE_LIMIT),
      archived
    )
    await db.userPreference.upsert({
      where: { userId_key: { userId, key: CONNECTOR_HISTORY_ARCHIVE_PREF_KEY } },
      create: { userId, key: CONNECTOR_HISTORY_ARCHIVE_PREF_KEY, value: JSON.stringify(merged) },
      update: { value: JSON.stringify(merged) },
    }).catch(() => {})
    users += 1
    archivedCount += archived.length
  }
  return { users, archived: archivedCount }
}
