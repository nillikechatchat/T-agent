import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  agentFindUnique: vi.fn(),
  prefFindUnique: vi.fn(),
  prefUpsert: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    agent: { findUnique: mocks.agentFindUnique },
    userPreference: { findUnique: mocks.prefFindUnique, upsert: mocks.prefUpsert },
  },
}))

import {
  listScheduleMutes,
  parseScheduleMutes,
  removeScheduleMute,
  resolveActiveScheduleMutes,
  saveScheduleMutes,
} from '@/lib/personal-schedule-mutes'

const now = new Date('2026-12-30T08:00:00.000Z')

describe('personal schedule mutes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.agentFindUnique.mockResolvedValue({ createdBy: 'user-1' })
    mocks.prefFindUnique.mockResolvedValue(null)
    mocks.prefUpsert.mockResolvedValue({})
  })

  it('parses only well-formed mute entries', () => {
    expect(parseScheduleMutes('not-json')).toEqual([])
    expect(parseScheduleMutes(JSON.stringify([
      { agentId: 'agent-1', goalId: 'g1', stepId: 's1', until: '2026-12-31T00:00:00.000Z' },
      { agentId: 'agent-1', goalId: 'g2', stepId: 's2', until: 'not-a-date' },
      { agentId: 'agent-1' },
      null,
    ]))).toEqual([
      { agentId: 'agent-1', goalId: 'g1', stepId: 's1', until: '2026-12-31T00:00:00.000Z' },
    ])
  })

  it('resolves active mutes scoped to the requested agent', async () => {
    mocks.prefFindUnique.mockResolvedValue({
      value: JSON.stringify([
        { agentId: 'agent-1', goalId: 'g1', stepId: 's1', until: '2026-12-31T00:00:00.000Z' },
        { agentId: 'agent-1', goalId: 'g2', stepId: 's2', until: '2026-12-29T00:00:00.000Z' },
        { agentId: 'agent-2', goalId: 'g3', stepId: 's3', until: '2026-12-31T00:00:00.000Z' },
      ]),
    })

    const mutes = await resolveActiveScheduleMutes('agent-1', now)

    expect(mutes).toEqual([
      { agentId: 'agent-1', goalId: 'g1', stepId: 's1', until: '2026-12-31T00:00:00.000Z' },
    ])
    expect(mocks.prefFindUnique).toHaveBeenCalledWith({
      where: { userId_key: { userId: 'user-1', key: 'personal.scheduleMutes' } },
      select: { value: true },
    })
  })

  it('returns no mutes when the agent has no owner or db lookup fails', async () => {
    mocks.agentFindUnique.mockResolvedValue(null)
    expect(await resolveActiveScheduleMutes('agent-1', now)).toEqual([])

    mocks.agentFindUnique.mockRejectedValue(new Error('db down'))
    expect(await resolveActiveScheduleMutes('agent-1', now)).toEqual([])
  })

  it('merges new mutes with existing entries and prunes expired ones', async () => {
    mocks.prefFindUnique.mockResolvedValue({
      value: JSON.stringify([
        { agentId: 'agent-1', goalId: 'old', stepId: 's-old', until: '2026-12-30T09:00:00.000Z' },
        { agentId: 'agent-1', goalId: 'g1', stepId: 's1', until: '2026-12-30T10:00:00.000Z' },
        { agentId: 'agent-1', goalId: 'expired', stepId: 's-exp', until: '2026-12-30T06:00:00.000Z' },
        { agentId: 'agent-2', goalId: 'g2', stepId: 's2', until: '2026-12-31T00:00:00.000Z' },
      ]),
    })

    const saved = await saveScheduleMutes('user-1', 'agent-1', [
      { goalId: 'g1', stepId: 's1', until: '2026-12-31T08:00:00.000Z' },
      { goalId: 'new', stepId: 's-new', until: '2026-12-31T08:00:00.000Z' },
    ], now)

    expect(saved).toBe(2)
    const upsert = mocks.prefUpsert.mock.calls[0][0]
    const stored = JSON.parse(upsert.update.value)
    expect(stored).toEqual([
      { agentId: 'agent-1', goalId: 'old', stepId: 's-old', until: '2026-12-30T09:00:00.000Z' },
      { agentId: 'agent-2', goalId: 'g2', stepId: 's2', until: '2026-12-31T00:00:00.000Z' },
      { agentId: 'agent-1', goalId: 'g1', stepId: 's1', until: '2026-12-31T08:00:00.000Z' },
      { agentId: 'agent-1', goalId: 'new', stepId: 's-new', until: '2026-12-31T08:00:00.000Z' },
    ])
  })

  it('lists active mutes for a user scoped to one agent', async () => {
    mocks.prefFindUnique.mockResolvedValue({
      value: JSON.stringify([
        { agentId: 'agent-1', goalId: 'g1', stepId: 's1', until: '2026-12-31T00:00:00.000Z' },
        { agentId: 'agent-1', goalId: 'g2', stepId: 's2', until: '2026-12-29T00:00:00.000Z' },
        { agentId: 'agent-2', goalId: 'g3', stepId: 's3', until: '2026-12-31T00:00:00.000Z' },
      ]),
    })
    expect(await listScheduleMutes('user-1', 'agent-1', now)).toEqual([
      { agentId: 'agent-1', goalId: 'g1', stepId: 's1', until: '2026-12-31T00:00:00.000Z' },
    ])
    expect(await listScheduleMutes('', 'agent-1', now)).toEqual([])
  })

  it('removes a single muted step and reports whether anything changed', async () => {
    mocks.prefFindUnique.mockResolvedValue({
      value: JSON.stringify([
        { agentId: 'agent-1', goalId: 'g1', stepId: 's1', until: '2026-12-31T00:00:00.000Z' },
        { agentId: 'agent-1', goalId: 'g2', stepId: 's2', until: '2026-12-31T00:00:00.000Z' },
      ]),
    })

    const removed = await removeScheduleMute('user-1', 'agent-1', { goalId: 'g1', stepId: 's1' })
    expect(removed).toBe(true)
    const stored = JSON.parse(mocks.prefUpsert.mock.calls[0][0].update.value)
    expect(stored).toEqual([
      { agentId: 'agent-1', goalId: 'g2', stepId: 's2', until: '2026-12-31T00:00:00.000Z' },
    ])

    mocks.prefUpsert.mockClear()
    const missing = await removeScheduleMute('user-1', 'agent-1', { goalId: 'gone', stepId: 'gone' })
    expect(missing).toBe(false)
    expect(mocks.prefUpsert).not.toHaveBeenCalled()
  })
})
