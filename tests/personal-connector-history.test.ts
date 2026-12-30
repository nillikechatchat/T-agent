import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  prefFindUnique: vi.fn(),
  prefUpsert: vi.fn(),
  agentFindUnique: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    userPreference: { findUnique: mocks.prefFindUnique, upsert: mocks.prefUpsert },
    agent: { findUnique: mocks.agentFindUnique },
  },
}))

import {
  listConnectorSyncHistory,
  parseConnectorSyncHistory,
  recordConnectorSyncHistory,
  resolveAgentConnectorSyncHistory,
} from '@/lib/personal-connector-history'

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

describe('personal connector sync history', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.prefFindUnique.mockResolvedValue(null)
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
    mocks.prefFindUnique.mockResolvedValue({ value: JSON.stringify(existing) })

    await recordConnectorSyncHistory('user-1', entry({ connectorId: 'conn-new' }))

    const stored = JSON.parse(mocks.prefUpsert.mock.calls[0][0].update.value)
    expect(stored).toHaveLength(200)
    expect(stored[0].connectorId).toBe('conn-1')
    expect(stored[199].connectorId).toBe('conn-new')
  })

  it('records into an empty preference and skips without a user id', async () => {
    await recordConnectorSyncHistory('user-1', entry())
    expect(JSON.parse(mocks.prefUpsert.mock.calls[0][0].create.value)).toEqual([entry()])

    mocks.prefUpsert.mockClear()
    await recordConnectorSyncHistory('', entry())
    expect(mocks.prefUpsert).not.toHaveBeenCalled()
  })

  it('lists history newest-first filtered by agent and connector', async () => {
    mocks.prefFindUnique.mockResolvedValue({
      value: JSON.stringify([
        entry({ at: '2026-12-30T08:00:00.000Z' }),
        entry({ connectorId: 'conn-2', at: '2026-12-30T10:00:00.000Z' }),
        entry({ agentId: 'agent-2', at: '2026-12-30T11:00:00.000Z' }),
      ]),
    })

    const all = await listConnectorSyncHistory('user-1', 'agent-1')
    expect(all.map((item) => item.connectorId)).toEqual(['conn-2', 'conn-1'])

    const filtered = await listConnectorSyncHistory('user-1', 'agent-1', { connectorId: 'conn-1' })
    expect(filtered.map((item) => item.connectorId)).toEqual(['conn-1'])

    const limited = await listConnectorSyncHistory('user-1', 'agent-1', { limit: 1 })
    expect(limited).toHaveLength(1)
    expect(await listConnectorSyncHistory('', 'agent-1')).toEqual([])
  })

  it('resolves history through the agent owner and degrades safely', async () => {
    mocks.prefFindUnique.mockResolvedValue({ value: JSON.stringify([entry()]) })
    expect(await resolveAgentConnectorSyncHistory('agent-1')).toHaveLength(1)

    mocks.agentFindUnique.mockResolvedValue(null)
    expect(await resolveAgentConnectorSyncHistory('agent-1')).toEqual([])

    mocks.agentFindUnique.mockRejectedValue(new Error('db down'))
    expect(await resolveAgentConnectorSyncHistory('agent-1')).toEqual([])
  })
})
