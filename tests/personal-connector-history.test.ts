import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  prefFindUnique: vi.fn(),
  prefFindMany: vi.fn(),
  prefUpsert: vi.fn(),
  agentFindUnique: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    userPreference: {
      findUnique: mocks.prefFindUnique,
      findMany: mocks.prefFindMany,
      upsert: mocks.prefUpsert,
    },
    agent: { findUnique: mocks.agentFindUnique },
  },
}))

import {
  CONNECTOR_HISTORY_ARCHIVE_PREF_KEY,
  CONNECTOR_HISTORY_PREF_KEY,
  listConnectorSyncHistory,
  listConnectorSyncHistoryArchive,
  parseConnectorSyncHistory,
  pruneConnectorSyncHistory,
  recordConnectorSyncHistory,
  resolveAgentConnectorSyncHistory,
  resolveAgentConnectorSyncHistoryArchive,
} from '@/lib/personal-connector-history'

const NOW = new Date('2026-12-30T12:00:00.000Z')

function entry(overrides: Record<string, unknown> = {}) {
  return {
    agentId: 'agent-1',
    connectorId: 'conn-1',
    connectorName: '工作邮箱',
    connectorType: 'email',
    status: 'ok',
    imported: 3,
    error: '',
    at: '2026-12-30T09:00:00.000Z',
    ...overrides,
  }
}

function mockStored(history: unknown[] | null, archive: unknown[] | null = null) {
  mocks.prefFindUnique.mockImplementation(async (query: { where?: { userId_key?: { key?: string } } }) => {
    const key = query?.where?.userId_key?.key
    if (key === CONNECTOR_HISTORY_PREF_KEY) return history ? { value: JSON.stringify(history) } : null
    if (key === CONNECTOR_HISTORY_ARCHIVE_PREF_KEY) return archive ? { value: JSON.stringify(archive) } : null
    return null
  })
}

describe('personal connector sync history', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.prefFindUnique.mockResolvedValue(null)
    mocks.prefFindMany.mockResolvedValue([])
    mocks.prefUpsert.mockResolvedValue({})
    mocks.agentFindUnique.mockResolvedValue({ createdBy: 'user-1' })
  })

  it('parses history entries and drops malformed ones', () => {
    expect(parseConnectorSyncHistory('not-json')).toEqual([])
    expect(parseConnectorSyncHistory(JSON.stringify([
      entry(),
      { connectorId: 'conn-2' },
      { ...entry({ connectorId: 'conn-3' }), at: 'bad-date' },
      null,
    ]))).toEqual([entry()])
  })

  it('appends entries and keeps at most 200', async () => {
    const existing = Array.from({ length: 200 }, (_, index) => entry({
      connectorId: `conn-${index}`,
      at: new Date(Date.UTC(2026, 11, 1, 0, index)).toISOString(),
    }))
    mockStored(existing)

    await recordConnectorSyncHistory('user-1', entry({ connectorId: 'conn-new' }), NOW)

    const stored = JSON.parse(mocks.prefUpsert.mock.calls[0][0].update.value)
    expect(stored).toHaveLength(200)
    expect(stored[0].connectorId).toBe('conn-1')
    expect(stored[199].connectorId).toBe('conn-new')
  })

  it('archives entries older than the retention window', async () => {
    const oldEntry = entry({ connectorId: 'conn-old', at: '2026-11-01T09:00:00.000Z' })
    const recent = entry({ connectorId: 'conn-recent', at: '2026-12-29T09:00:00.000Z' })
    const fresh = entry({ connectorId: 'conn-fresh', at: '2026-12-30T11:00:00.000Z' })
    mockStored([oldEntry, recent], [])

    await recordConnectorSyncHistory('user-1', fresh, NOW)

    const activeCall = mocks.prefUpsert.mock.calls.find((call) => (
      call[0].where.userId_key.key === CONNECTOR_HISTORY_PREF_KEY
    ))
    const archiveCall = mocks.prefUpsert.mock.calls.find((call) => (
      call[0].where.userId_key.key === CONNECTOR_HISTORY_ARCHIVE_PREF_KEY
    ))
    if (!activeCall || !archiveCall) throw new Error('expected active and archive upserts')
    expect(JSON.parse(activeCall[0].update.value).map((item: { connectorId: string }) => item.connectorId))
      .toEqual(['conn-recent', 'conn-fresh'])
    expect(JSON.parse(archiveCall[0].update.value)).toEqual([oldEntry])
  })

  it('records into an empty preference and skips without a user id', async () => {
    await recordConnectorSyncHistory('user-1', entry())
    expect(JSON.parse(mocks.prefUpsert.mock.calls[0][0].create.value)).toEqual([entry()])

    mocks.prefUpsert.mockClear()
    await recordConnectorSyncHistory('', entry())
    expect(mocks.prefUpsert).not.toHaveBeenCalled()
  })

  it('lists history newest-first filtered by agent and connector', async () => {
    mockStored([
      entry({ at: '2026-12-30T08:00:00.000Z' }),
      entry({ connectorId: 'conn-2', at: '2026-12-30T10:00:00.000Z' }),
      entry({ agentId: 'agent-2', at: '2026-12-30T11:00:00.000Z' }),
      entry({ connectorId: 'conn-old', at: '2026-11-01T09:00:00.000Z' }),
    ])

    const all = await listConnectorSyncHistory('user-1', 'agent-1', { now: NOW })
    expect(all.map((item) => item.connectorId)).toEqual(['conn-2', 'conn-1'])

    const filtered = await listConnectorSyncHistory('user-1', 'agent-1', { connectorId: 'conn-1', now: NOW })
    expect(filtered.map((item) => item.connectorId)).toEqual(['conn-1'])

    const limited = await listConnectorSyncHistory('user-1', 'agent-1', { limit: 1, now: NOW })
    expect(limited).toHaveLength(1)
    expect(await listConnectorSyncHistory('', 'agent-1')).toEqual([])
  })

  it('lists archived history per connector and resolves it through the owner', async () => {
    mockStored(null, [
      entry({ connectorId: 'conn-1', at: '2026-11-02T09:00:00.000Z' }),
      entry({ connectorId: 'conn-2', at: '2026-11-03T09:00:00.000Z' }),
      entry({ agentId: 'agent-2', connectorId: 'conn-1', at: '2026-11-04T09:00:00.000Z' }),
    ])

    const all = await listConnectorSyncHistoryArchive('user-1', 'agent-1')
    expect(all.map((item) => item.connectorId)).toEqual(['conn-2', 'conn-1'])
    const filtered = await listConnectorSyncHistoryArchive('user-1', 'agent-1', { connectorId: 'conn-1' })
    expect(filtered.map((item) => item.connectorId)).toEqual(['conn-1'])
    expect(await listConnectorSyncHistoryArchive('', 'agent-1')).toEqual([])
    expect(await resolveAgentConnectorSyncHistoryArchive('agent-1', { limit: 1 })).toHaveLength(1)
  })

  it('prunes expired history into per-connector archives capped at 30', async () => {
    const expired = Array.from({ length: 35 }, (_, index) => entry({
      connectorId: 'conn-1',
      at: new Date(Date.UTC(2026, 10, 1, 0, index)).toISOString(),
    }))
    mocks.prefFindMany.mockResolvedValue([
      { userId: 'user-1', key: CONNECTOR_HISTORY_PREF_KEY, value: JSON.stringify(expired) },
      { userId: 'user-1', key: CONNECTOR_HISTORY_ARCHIVE_PREF_KEY, value: '[]' },
    ])

    const result = await pruneConnectorSyncHistory(NOW)

    expect(result).toEqual({ users: 1, archived: 35 })
    const archiveWrite = mocks.prefUpsert.mock.calls.find((call) => (
      call[0].where.userId_key.key === CONNECTOR_HISTORY_ARCHIVE_PREF_KEY
    ))
    if (!archiveWrite) throw new Error('expected archive upsert')
    const storedArchive = JSON.parse(archiveWrite[0].update.value)
    expect(storedArchive).toHaveLength(30)
    expect(storedArchive[0].at).toBe(expired[5].at)
    expect(storedArchive[29].at).toBe(expired[34].at)
  })

  it('skips pruning when all history entries are within the retention window', async () => {
    mocks.prefFindMany.mockResolvedValue([
      { userId: 'user-1', key: CONNECTOR_HISTORY_PREF_KEY, value: JSON.stringify([entry()]) },
    ])
    expect(await pruneConnectorSyncHistory(NOW)).toEqual({ users: 0, archived: 0 })
    expect(mocks.prefUpsert).not.toHaveBeenCalled()
  })

  it('resolves history through the agent owner and degrades safely', async () => {
    mockStored([entry()])
    expect(await resolveAgentConnectorSyncHistory('agent-1', { now: NOW })).toHaveLength(1)

    mocks.agentFindUnique.mockResolvedValue(null)
    expect(await resolveAgentConnectorSyncHistory('agent-1', { now: NOW })).toEqual([])

    mocks.agentFindUnique.mockRejectedValue(new Error('db down'))
    expect(await resolveAgentConnectorSyncHistory('agent-1', { now: NOW })).toEqual([])
  })
})
