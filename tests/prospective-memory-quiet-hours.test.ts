import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  update: vi.fn(),
  taskCreate: vi.fn(),
  resolveAgentQuietHours: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    prospectiveMemory: {
      findUnique: mocks.findUnique,
      update: mocks.update,
    },
    task: { create: mocks.taskCreate },
  },
}))
vi.mock('@/lib/personal-quiet-hours', () => ({
  isQuietHours: (now: Date, config: { enabled: boolean; start: string; end: string }) => {
    if (!config.enabled) return false
    const current = now.getHours() * 60 + now.getMinutes()
    const toMinutes = (clock: string) => {
      const [hour, minute] = clock.split(':').map(Number)
      return hour * 60 + minute
    }
    const start = toMinutes(config.start)
    const end = toMinutes(config.end)
    return start < end ? current >= start && current < end : current >= start || current < end
  },
  quietHoursResumeAt: (now: Date, config: { end: string }) => {
    const [hour, minute] = config.end.split(':').map(Number)
    const resume = new Date(now)
    resume.setHours(hour, minute, 0, 0)
    if (resume.getTime() <= now.getTime()) resume.setDate(resume.getDate() + 1)
    return resume
  },
  resolveAgentQuietHours: mocks.resolveAgentQuietHours,
}))

import { fireIntention } from '@/lib/prospective-memory'

describe('prospective intention quiet hours', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.findUnique.mockResolvedValue({
      id: 'intent-1',
      agentId: 'personal-1',
      intention: '周五提醒复盘',
      triggerType: 'time',
      status: 'pending',
      importance: 0.7,
      createdBy: 'user-1',
    })
    mocks.update.mockResolvedValue({ id: 'intent-1' })
    mocks.taskCreate.mockResolvedValue({ id: 'task-1' })
    mocks.resolveAgentQuietHours.mockResolvedValue({
      enabled: false,
      start: '22:00',
      end: '07:00',
      timezone: '',
    })
  })

  it('defers time-based intentions during quiet hours', async () => {
    mocks.resolveAgentQuietHours.mockResolvedValue({
      enabled: true,
      start: '00:00',
      end: '23:59',
      timezone: '',
    })

    const result = await fireIntention('intent-1')

    expect(result.success).toBe(false)
    expect(result.deferred).toBe(true)
    expect(result.resumeAt).toBeTruthy()
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'intent-1' },
      data: expect.objectContaining({ triggerAt: expect.any(Date) }),
    }))
    expect(mocks.taskCreate).not.toHaveBeenCalled()
  })

  it('fires immediately when quiet hours are respected but disabled', async () => {
    const result = await fireIntention('intent-1')

    expect(result.success).toBe(true)
    expect(result.taskId).toBe('task-1')
    expect(mocks.taskCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ agentId: 'personal-1' }),
    }))
  })

  it('lets manual triggers bypass quiet hours', async () => {
    mocks.resolveAgentQuietHours.mockResolvedValue({
      enabled: true,
      start: '00:00',
      end: '23:59',
      timezone: '',
    })

    const result = await fireIntention('intent-1', { respectQuietHours: false })

    expect(result.success).toBe(true)
    expect(mocks.taskCreate).toHaveBeenCalled()
  })
})
