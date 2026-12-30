import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  findMany: vi.fn(),
  findFirst: vi.fn(),
  findUnique: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
  upsertInboxItem: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    personalConnector: {
      create: mocks.create,
      findMany: mocks.findMany,
      findFirst: mocks.findFirst,
      findUnique: mocks.findUnique,
      update: mocks.update,
      delete: mocks.delete,
    },
  },
}))
vi.mock('@/lib/personal-inbox', () => ({
  upsertInboxItem: mocks.upsertInboxItem,
}))

import { encryptApiKey } from '@/lib/crypto'
import {
  createPersonalConnector,
  parseICalendar,
  syncDuePersonalConnectors,
  syncPersonalConnector,
} from '@/lib/personal-connectors'

const ICS = [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'BEGIN:VEVENT',
  'UID:event-1',
  'SUMMARY:团队同步\\, 周会',
  'DESCRIPTION:讨论发布计划\\n准备材料',
  'LOCATION:会议室 A',
  'DTSTART:20261231T100000Z',
  'DTEND:20261231T110000Z',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:event-old',
  'SUMMARY:过期事件',
  'DTSTART:20200101T100000Z',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:event-allday',
  'SUMMARY:季度规划',
  'DTSTART:20270103',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n')

const NOW = new Date('2026-12-30T09:00:00.000Z')

describe('personal connectors', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.create.mockResolvedValue({ id: 'connector-1' })
    mocks.findMany.mockResolvedValue([])
    mocks.findFirst.mockResolvedValue({ id: 'connector-1', agentId: 'personal-1', type: 'ical', enabled: true })
    mocks.update.mockResolvedValue({ id: 'connector-1' })
    mocks.delete.mockResolvedValue({ id: 'connector-1' })
    mocks.upsertInboxItem.mockResolvedValue({ id: 'inbox-1' })
  })

  it('parses VEVENTs, unescapes text, and filters the time window', () => {
    const events = parseICalendar(ICS, { now: NOW, horizonDays: 60 })

    expect(events).toHaveLength(2)
    expect(events[0]).toEqual(expect.objectContaining({
      uid: 'event-1',
      title: '团队同步, 周会',
      description: '讨论发布计划\n准备材料',
      location: '会议室 A',
      allDay: false,
    }))
    expect(events[1]).toEqual(expect.objectContaining({
      uid: 'event-allday',
      title: '季度规划',
      allDay: true,
    }))
  })

  it('rejects localhost calendar URLs', async () => {
    await expect(createPersonalConnector({
      agentId: 'personal-1',
      name: '内网日历',
      url: 'http://127.0.0.1/calendar.ics',
    })).rejects.toThrow('URL 不合法')
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it('syncs calendar events into the unified inbox', async () => {
    mocks.findUnique.mockResolvedValue({
      id: 'connector-1',
      agentId: 'personal-1',
      name: '工作日历',
      type: 'ical',
      enabled: true,
      configEnc: encryptApiKey(JSON.stringify({ url: 'https://calendar.example.com/feed.ics' })),
    })
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => ICS,
    })
    vi.stubGlobal('fetch', fetchMock)

    const result = await syncPersonalConnector('connector-1', NOW)

    expect(result.status).toBe('ok')
    expect(result.imported).toBe(2)
    expect(fetchMock).toHaveBeenCalledWith(
      'https://calendar.example.com/feed.ics',
      expect.objectContaining({ redirect: 'error' })
    )
    expect(mocks.upsertInboxItem).toHaveBeenCalledWith(expect.objectContaining({
      agentId: 'personal-1',
      source: 'calendar',
      externalId: 'connector-1:event-1',
      kind: 'event',
      title: '团队同步, 周会',
      dueAt: new Date('2026-12-31T10:00:00.000Z'),
    }))
    expect(mocks.update).toHaveBeenLastCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'idle', lastSyncAt: NOW }),
    }))
    vi.unstubAllGlobals()
  })

  it('records an error when the calendar server fails', async () => {
    mocks.findUnique.mockResolvedValue({
      id: 'connector-1',
      agentId: 'personal-1',
      name: '工作日历',
      type: 'ical',
      enabled: true,
      configEnc: encryptApiKey(JSON.stringify({ url: 'https://calendar.example.com/feed.ics' })),
    })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 500 }))

    const result = await syncPersonalConnector('connector-1', NOW)

    expect(result).toEqual(expect.objectContaining({ status: 'error' }))
    expect(mocks.update).toHaveBeenLastCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'error', lastError: '日历服务器返回 500' }),
    }))
    vi.unstubAllGlobals()
  })

  it('syncs only due connectors', async () => {
    mocks.findMany.mockResolvedValue([{ id: 'connector-1' }])
    mocks.findUnique.mockResolvedValue({
      id: 'connector-1',
      agentId: 'personal-1',
      name: '工作日历',
      type: 'ical',
      enabled: true,
      configEnc: encryptApiKey(JSON.stringify({ url: 'https://calendar.example.com/feed.ics' })),
    })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, text: async () => ICS }))

    const results = await syncDuePersonalConnectors(NOW)

    expect(results).toHaveLength(1)
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ enabled: true, type: 'ical' }),
      take: 5,
    }))
    vi.unstubAllGlobals()
  })
})
