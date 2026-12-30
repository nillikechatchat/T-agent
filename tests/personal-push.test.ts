import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  agentFindUnique: vi.fn(),
  prefFindUnique: vi.fn(),
  prefUpsert: vi.fn(),
  resolveAgentQuietHours: vi.fn(),
  isQuietHours: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    agent: { findUnique: mocks.agentFindUnique },
    userPreference: { findUnique: mocks.prefFindUnique, upsert: mocks.prefUpsert },
  },
}))
vi.mock('@/lib/personal-quiet-hours', () => ({
  resolveAgentQuietHours: mocks.resolveAgentQuietHours,
  isQuietHours: mocks.isQuietHours,
}))

import { decryptApiKey } from '@/lib/crypto'
import {
  createPersonalPushChannel,
  deletePersonalPushChannel,
  dispatchPersonalPush,
  listPersonalPushChannels,
  parsePushChannels,
  PERSONAL_PUSH_EVENTS,
  PERSONAL_PUSH_PREF_KEY,
  sendPersonalPushTest,
  signPersonalPushPayload,
  updatePersonalPushChannel,
} from '@/lib/personal-push'

const NOW = new Date('2026-12-30T09:00:00.000Z')

function mockStored(value: unknown) {
  mocks.prefFindUnique.mockResolvedValue(
    value === null ? null : { value: typeof value === 'string' ? value : JSON.stringify(value) }
  )
}

function savedChannels() {
  const call = mocks.prefUpsert.mock.calls[mocks.prefUpsert.mock.calls.length - 1]
  return JSON.parse(call[0].update.value) as Array<Record<string, unknown>>
}

describe('personal push channels', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.agentFindUnique.mockResolvedValue({ createdBy: 'user-1' })
    mocks.prefFindUnique.mockResolvedValue(null)
    mocks.prefUpsert.mockResolvedValue({})
    mocks.resolveAgentQuietHours.mockResolvedValue({
      enabled: false,
      start: '22:00',
      end: '07:00',
      timezone: '',
    })
    mocks.isQuietHours.mockReturnValue(false)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('creates a signed channel, masks query tokens and stores the encrypted secret', async () => {
    const created = await createPersonalPushChannel('user-1', {
      name: ' 我的机器人 ',
      url: 'https://hooks.example.com/tagent?token=secret-value',
      events: ['daily_plan', 'weekly_review', 'unknown-event'],
    })

    expect(created.channel).toEqual(expect.objectContaining({
      name: '我的机器人',
      url: 'https://hooks.example.com/tagent',
      events: ['daily_plan', 'weekly_review'],
      enabled: true,
    }))
    expect(created.secret.startsWith('pwhsec_')).toBe(true)

    const [saved] = savedChannels()
    expect(saved.url).toBe('https://hooks.example.com/tagent?token=secret-value')
    expect(decryptApiKey(String(saved.secretEnc))).toBe(created.secret)
    expect(mocks.prefUpsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId_key: { userId: 'user-1', key: PERSONAL_PUSH_PREF_KEY } },
    }))
  })

  it('rejects internal urls and channel overflow', async () => {
    await expect(createPersonalPushChannel('user-1', { url: 'http://127.0.0.1/hook' }))
      .rejects.toThrow('不合法')

    mockStored(Array.from({ length: 10 }, (_, index) => ({
      id: `push-${index}`,
      name: '通道',
      url: 'https://hooks.example.com/tagent',
      secretEnc: 'x',
      events: [...PERSONAL_PUSH_EVENTS],
    })))
    await expect(createPersonalPushChannel('user-1', { url: 'https://hooks.example.com/tagent' }))
      .rejects.toThrow('最多配置')
  })

  it('lists masked channels, updates toggles and deletes by id', async () => {
    await createPersonalPushChannel('user-1', {
      name: '机器人',
      url: 'https://hooks.example.com/tagent?token=abc',
    })
    const [stored] = savedChannels()
    mockStored([stored])

    const list = await listPersonalPushChannels('user-1')
    expect(list).toHaveLength(1)
    expect(list[0].url).toBe('https://hooks.example.com/tagent')

    const updated = await updatePersonalPushChannel('user-1', String(stored.id), {
      enabled: false,
      events: ['briefing'],
    })
    expect(updated).toEqual(expect.objectContaining({ enabled: false, events: ['briefing'] }))
    expect(await updatePersonalPushChannel('user-1', 'missing', { enabled: true })).toBeNull()

    mockStored([{ ...stored, enabled: false, events: ['briefing'] }])
    expect(await deletePersonalPushChannel('user-1', String(stored.id))).toBe(true)
    expect(savedChannels()).toEqual([])
    expect(await deletePersonalPushChannel('user-1', 'missing')).toBe(false)
  })

  it('dispatches signed payloads once per dedupe key and skips inactive channels', async () => {
    const first = await createPersonalPushChannel('user-1', {
      name: '启用通道',
      url: 'https://hooks.example.com/a',
      events: ['daily_plan'],
    })
    const [storedFirst] = savedChannels()
    const storedDisabled = { ...storedFirst, id: 'push-disabled', name: '停用通道', enabled: false }
    const storedOtherEvent = { ...storedFirst, id: 'push-other', name: '仅周复盘', events: ['weekly_review'] }
    mockStored([storedFirst, storedDisabled, storedOtherEvent])

    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 })
    vi.stubGlobal('fetch', fetchMock)

    const result = await dispatchPersonalPush('agent-1', 'daily_plan', '2026-12-30', {
      dateKey: '2026-12-30',
      summary: '今日计划',
    }, NOW)

    expect(result).toEqual({ delivered: 1, failed: 0, skipped: 2 })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://hooks.example.com/a')
    expect(init.method).toBe('POST')
    expect(init.redirect).toBe('error')
    expect(init.headers['x-tagent-event']).toBe('daily_plan')
    expect(init.headers['x-tagent-delivery']).toMatch(/^push_/)
    expect(init.headers['x-tagent-signature']).toBe(
      `sha256=${signPersonalPushPayload(first.secret, init.body)}`
    )
    const payload = JSON.parse(init.body)
    expect(payload).toEqual(expect.objectContaining({
      event: 'daily_plan',
      data: expect.objectContaining({ agentId: 'agent-1', dateKey: '2026-12-30' }),
    }))
    expect(payload.sentAt).toBe(NOW.toISOString())

    const afterFirst = savedChannels()
    expect(afterFirst[0].sentKeys).toEqual(['daily_plan:2026-12-30'])
    expect(afterFirst[0].lastDeliveryAt).toBe(NOW.toISOString())

    mockStored(afterFirst)
    const again = await dispatchPersonalPush('agent-1', 'daily_plan', '2026-12-30', {}, NOW)
    expect(again).toEqual({ delivered: 0, failed: 0, skipped: 3 })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('skips dispatch during quiet hours', async () => {
    const created = await createPersonalPushChannel('user-1', {
      url: 'https://hooks.example.com/a',
      events: ['reminder'],
    })
    const [stored] = savedChannels()
    mockStored([stored])
    mocks.isQuietHours.mockReturnValue(true)
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    const result = await dispatchPersonalPush('agent-1', 'reminder', 'ids-1', { count: 1 }, NOW)

    expect(result).toEqual({ delivered: 0, failed: 0, skipped: 1 })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(created.secret.startsWith('pwhsec_')).toBe(true)
  })

  it('records delivery failures on the channel without throwing', async () => {
    await createPersonalPushChannel('user-1', {
      url: 'https://hooks.example.com/a',
      events: ['briefing'],
    })
    const [stored] = savedChannels()
    mockStored([stored])
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 500 }))

    const result = await dispatchPersonalPush('agent-1', 'briefing', '2026-12-30', {}, NOW)

    expect(result).toEqual({ delivered: 0, failed: 1, skipped: 0 })
    const [after] = savedChannels()
    expect(after.lastError).toBe('接收端返回 500')
    expect(after.sentKeys).toEqual([])
  })

  it('sends a signed test push and persists the delivery result', async () => {
    await createPersonalPushChannel('user-1', { url: 'https://hooks.example.com/a' })
    const [stored] = savedChannels()
    mockStored([stored])
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 })
    vi.stubGlobal('fetch', fetchMock)

    const result = await sendPersonalPushTest('user-1', String(stored.id), NOW)

    expect(result).toEqual({ ok: true })
    const [, init] = fetchMock.mock.calls[0]
    expect(init.headers['x-tagent-event']).toBe('test')
    expect(JSON.parse(init.body).data).toEqual(expect.objectContaining({ test: true }))
    expect(savedChannels()[0].lastDeliveryAt).toBe(NOW.toISOString())
    expect(await sendPersonalPushTest('user-1', 'missing', NOW)).toEqual({
      ok: false,
      error: '推送通道不存在',
    })
  })

  it('tolerates malformed stored preferences', () => {
    expect(parsePushChannels(null)).toEqual([])
    expect(parsePushChannels('not-json')).toEqual([])
    expect(parsePushChannels(JSON.stringify([{ id: 'x' }, null, 'str']))).toEqual([])
    expect(parsePushChannels(JSON.stringify([{
      id: 'push-1',
      url: 'https://hooks.example.com/a',
      secretEnc: 'enc',
      events: ['nope'],
      sentKeys: ['a', 1, 'b'],
    }]))).toEqual([
      expect.objectContaining({
        id: 'push-1',
        events: [...PERSONAL_PUSH_EVENTS],
        sentKeys: ['a', 'b'],
      }),
    ])
  })
})
