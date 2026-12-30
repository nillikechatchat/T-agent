import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  agentFindUnique: vi.fn(),
  blockFindMany: vi.fn(),
  revisionFindMany: vi.fn(),
  memoryFindMany: vi.fn(),
  goalFindMany: vi.fn(),
  inboxFindMany: vi.fn(),
  taskFindMany: vi.fn(),
  reminderFindMany: vi.fn(),
  conversationFindMany: vi.fn(),
  prefFindUnique: vi.fn(),
  auditCreate: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    agent: { findUnique: mocks.agentFindUnique },
    memoryBlock: { findMany: mocks.blockFindMany },
    memoryBlockRevision: { findMany: mocks.revisionFindMany },
    memory: { findMany: mocks.memoryFindMany },
    personalGoal: { findMany: mocks.goalFindMany },
    personalInboxItem: { findMany: mocks.inboxFindMany },
    task: { findMany: mocks.taskFindMany },
    prospectiveMemory: { findMany: mocks.reminderFindMany },
    conversation: { findMany: mocks.conversationFindMany },
    userPreference: { findUnique: mocks.prefFindUnique },
    auditLog: { create: mocks.auditCreate },
  },
}))

import { exportPersonalData } from '@/lib/personal-privacy'

describe('personal data export', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.agentFindUnique.mockResolvedValue({
      id: 'personal-1',
      name: 'Nova',
      type: 'personal',
      description: '长期助理',
      createdBy: 'user-1',
    })
    mocks.blockFindMany.mockResolvedValue([
      { label: 'user_prefs', content: '偏好简洁回复', version: 2, updatedAt: new Date() },
    ])
    mocks.revisionFindMany.mockResolvedValue([
      {
        label: 'user_prefs',
        action: 'update',
        contentBefore: '偏好详细回复',
        contentAfter: '偏好简洁回复',
        version: 2,
        createdAt: new Date(),
      },
    ])
    mocks.memoryFindMany.mockResolvedValue([
      {
        type: 'long_term',
        category: 'user_preference',
        content: '偏好简洁回复',
        summary: '回复风格',
        importance: 0.9,
        tags: 'style',
        createdAt: new Date(),
      },
    ])
    mocks.goalFindMany.mockResolvedValue([])
    mocks.inboxFindMany.mockResolvedValue([])
    mocks.taskFindMany.mockResolvedValue([])
    mocks.reminderFindMany.mockResolvedValue([])
    mocks.conversationFindMany.mockResolvedValue([])
    mocks.prefFindUnique.mockResolvedValue({
      value: JSON.stringify([
        {
          agentId: 'personal-1',
          key: 'daily_plan:2026-12-30',
          snoozedUntil: new Date(Date.now() + 3_600_000).toISOString(),
          updatedAt: new Date().toISOString(),
        },
        {
          agentId: 'other-agent',
          key: 'foreign',
          snoozedUntil: new Date(Date.now() + 3_600_000).toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ]),
    })
    mocks.auditCreate.mockResolvedValue({ id: 'audit-1' })
  })

  it('exports user-visible personal data and records an audit entry', async () => {
    const data = await exportPersonalData('personal-1', 'user-1')

    expect(data.schemaVersion).toBe(1)
    expect(data.agent.name).toBe('Nova')
    expect(data.profile[0]).toEqual(expect.objectContaining({ label: 'user_prefs', version: 2 }))
    expect(data.memoryBlockHistory[0]).toEqual(expect.objectContaining({
      action: 'update',
      contentAfter: '偏好简洁回复',
    }))
    expect(data.counts).toEqual({
      profile: 1,
      memoryBlockHistory: 1,
      memories: 1,
      goals: 0,
      inbox: 0,
      tasks: 0,
      reminders: 0,
      conversations: 0,
      actionStates: 1,
    })
    expect(data.actionStates).toEqual([
      expect.objectContaining({ agentId: 'personal-1', key: 'daily_plan:2026-12-30' }),
    ])
    expect(data.agent).not.toHaveProperty('createdBy')
    expect(mocks.auditCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        agentId: 'personal-1',
        userId: 'user-1',
        action: 'personal.data.export',
      }),
    }))
    expect(JSON.stringify(data)).not.toContain('apiKey')
    expect(JSON.stringify(data)).not.toContain('accessToken')
  })

  it('rejects export for a missing agent', async () => {
    mocks.agentFindUnique.mockResolvedValue(null)
    await expect(exportPersonalData('missing', 'user-1')).rejects.toThrow('智能体不存在')
  })
})
