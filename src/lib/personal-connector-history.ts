import { db } from '@/lib/db'

export const CONNECTOR_HISTORY_PREF_KEY = 'personal.connectorSyncHistory'
export const CONNECTOR_HISTORY_LIMIT = 200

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

export function parseConnectorSyncHistory(raw: string | null | undefined): ConnectorSyncHistoryEntry[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const entries: ConnectorSyncHistoryEntry[] = []
    for (const item of parsed.slice(-CONNECTOR_HISTORY_LIMIT)) {
      if (!item || typeof item !== 'object') continue
      const record = item as Record<string, unknown>
      const connectorId = typeof record.connectorId === 'string' ? record.connectorId : ''
      const agentId = typeof record.agentId === 'string' ? record.agentId : ''
      const at = typeof record.at === 'string' && Number.isFinite(new Date(record.at).getTime())
        ? record.at
        : ''
      if (!connectorId || !agentId || !at) continue
      entries.push({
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
      })
    }
    return entries
  } catch {
    return []
  }
}

/**
 * 追加一条连接器同步记录，保留最近 200 条。
 * 单次同步失败不应阻塞写入，调用方负责容错。
 */
export async function recordConnectorSyncHistory(
  userId: string,
  entry: ConnectorSyncHistoryEntry
): Promise<void> {
  if (!userId) return
  const pref = await db.userPreference.findUnique({
    where: { userId_key: { userId, key: CONNECTOR_HISTORY_PREF_KEY } },
    select: { value: true },
  })
  const existing = parseConnectorSyncHistory(pref?.value)
  const next = [...existing, entry].slice(-CONNECTOR_HISTORY_LIMIT)
  await db.userPreference.upsert({
    where: { userId_key: { userId, key: CONNECTOR_HISTORY_PREF_KEY } },
    create: { userId, key: CONNECTOR_HISTORY_PREF_KEY, value: JSON.stringify(next) },
    update: { value: JSON.stringify(next) },
  })
}

export async function listConnectorSyncHistory(
  userId: string,
  agentId: string,
  options: { connectorId?: string; limit?: number } = {}
): Promise<ConnectorSyncHistoryEntry[]> {
  if (!userId) return []
  const limit = Math.min(100, Math.max(1, Math.floor(options.limit ?? 20)))
  const pref = await db.userPreference.findUnique({
    where: { userId_key: { userId, key: CONNECTOR_HISTORY_PREF_KEY } },
    select: { value: true },
  })
  return parseConnectorSyncHistory(pref?.value)
    .filter((entry) => (
      entry.agentId === agentId
      && (!options.connectorId || entry.connectorId === options.connectorId)
    ))
    .sort((left, right) => right.at.localeCompare(left.at))
    .slice(0, limit)
}

export async function resolveAgentConnectorSyncHistory(
  agentId: string,
  options: { connectorId?: string; limit?: number } = {}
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
