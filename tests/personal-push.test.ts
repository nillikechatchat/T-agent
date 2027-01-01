import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  agentFindUnique: vi.fn(),
  prefFindUnique: vi.fn(),
  prefUpsert: vi.fn(),
  prefFindMany: vi.fn(),
  resolveAgentQuietHours: vi.fn(),
  isQuietHours: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    agent: { findUnique: mocks.agentFindUnique },
    userPreference: {
      findUnique: mocks.prefFindUnique,
      upsert: mocks.prefUpsert,
      findMany: mocks.prefFindMany,
    },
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
  dispatchUserPush,
  listChannelPushDeliveries,
  listPersonalPushChannels,
  parsePushChannels,
  PERSONAL_PUSH_EVENTS,
  PERSONAL_PUSH_PREF_KEY,
  personalPushRetryDelayMs,
  retryPersonalPushes,
  retryPersonalPushDelivery,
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
    mocks.prefFindMany.mockResolvedValue([])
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

  it('dispatches platform pushes by user without agent lookup or quiet hours', async () => {
    await createPersonalPushChannel('user-1', {
      url: 'https://hooks.example.com/billing',
      events: ['billing_reminder'],
    })
    const [stored] = savedChannels()
    mockStored([stored])
    mocks.isQuietHours.mockReturnValue(true)
    mocks.agentFindUnique.mockClear()
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 })
    vi.stubGlobal('fetch', fetchMock)

    const result = await dispatchUserPush(
      'user-1',
      'billing_reminder',
      'renewal:user-1:2026-12-31',
      { kind: 'billing_reminder', reason: 'subscription_renewal' },
      NOW
    )

    expect(result).toEqual({ delivered: 1, failed: 0, skipped: 0 })
    expect(mocks.agentFindUnique).not.toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [, init] = fetchMock.mock.calls[0]
    expect(init.headers['x-tagent-event']).toBe('billing_reminder')
    expect(JSON.parse(init.body).data).toEqual(expect.objectContaining({
      kind: 'billing_reminder',
      reason: 'subscription_renewal',
    }))
    expect(savedChannels()[0].sentKeys).toEqual(['billing_reminder:renewal:user-1:2026-12-31'])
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

  it('computes push retry backoff from five minutes up to six hours', () => {
    expect(personalPushRetryDelayMs(1)).toBe(5 * 60_000)
    expect(personalPushRetryDelayMs(2)).toBe(10 * 60_000)
    expect(personalPushRetryDelayMs(3)).toBe(20 * 60_000)
    expect(personalPushRetryDelayMs(30)).toBe(6 * 60 * 60_000)
  })

  it('queues failed deliveries and retries them once backoff expires', async () => {
    await createPersonalPushChannel('user-1', {
      url: 'https://hooks.example.com/a',
      events: ['briefing'],
    })
    const [created] = savedChannels()
    mockStored([created])
    const fetchMock = vi.fn().mockResolvedValueOnce({ ok: false, status: 503 })
    vi.stubGlobal('fetch', fetchMock)

    const failed = await dispatchPersonalPush('agent-1', 'briefing', '2026-12-30', { summary: '简报' }, NOW)

    expect(failed).toEqual({ delivered: 0, failed: 1, skipped: 0 })
    const queuedList = savedChannels()
    const queued = queuedList[0]
    const pending = queued.pending as Array<Record<string, unknown>>
    expect(pending).toHaveLength(1)
    expect(pending[0].attempts).toBe(1)
    expect(pending[0].nextAttemptAt).toBe(new Date(NOW.getTime() + 5 * 60_000).toISOString())
    expect(queued.history).toEqual([
      expect.objectContaining({ status: 'failed', attempts: 1, error: '接收端返回 503' }),
    ])

    mockStored(queuedList)
    mocks.prefFindMany.mockResolvedValue([{ userId: 'user-1', value: JSON.stringify(queuedList) }])
    const list = await listPersonalPushChannels('user-1')
    expect(list[0].pendingCount).toBe(1)

    fetchMock.mockResolvedValueOnce({ ok: true, status: 200 })
    expect(await retryPersonalPushes(NOW)).toEqual({ users: 0, retried: 0, delivered: 0 })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    expect(await retryPersonalPushes(new Date(NOW.getTime() + 5 * 60_000))).toEqual({
      users: 1,
      retried: 1,
      delivered: 1,
    })
    const [recovered] = savedChannels()
    expect(recovered.pending).toEqual([])
    expect(recovered.lastError).toBe('')
    expect(recovered.sentKeys).toEqual(['briefing:2026-12-30'])
    const recoveredHistory = recovered.history as Array<Record<string, unknown>>
    expect(recoveredHistory).toHaveLength(2)
    expect(recoveredHistory[1]).toEqual(expect.objectContaining({
      status: 'delivered',
      attempts: 2,
      error: '',
    }))
  })

  it('drops a retry once it reaches the maximum attempts and skips during quiet hours', async () => {
    await createPersonalPushChannel('user-1', { url: 'https://hooks.example.com/a' })
    const [base] = savedChannels()
    const pendingItem = {
      id: 'push_p1',
      event: 'daily_plan',
      dedupeKey: '2026-12-30',
      payload: { agentId: 'agent-1' },
      attempts: 4,
      nextAttemptAt: '2026-12-30T08:00:00.000Z',
      createdAt: '2026-12-30T08:00:00.000Z',
      lastError: '网络超时',
    }
    const stored = { ...base, pending: [pendingItem], history: [] }
    mocks.prefFindMany.mockResolvedValue([{ userId: 'user-1', value: JSON.stringify([stored]) }])

    mocks.isQuietHours.mockReturnValue(true)
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    expect(await retryPersonalPushes(NOW)).toEqual({ users: 0, retried: 0, delivered: 0 })
    expect(fetchMock).not.toHaveBeenCalled()

    mocks.isQuietHours.mockReturnValue(false)
    fetchMock.mockResolvedValue({ ok: false, status: 502 })
    expect(await retryPersonalPushes(NOW)).toEqual({ users: 1, retried: 1, delivered: 0 })
    const [after] = savedChannels()
    expect(after.pending).toEqual([])
    const afterHistory = after.history as Array<Record<string, unknown>>
    expect(afterHistory).toHaveLength(1)
    expect(afterHistory[0]).toEqual(expect.objectContaining({ status: 'failed', attempts: 5 }))
  })

  it('keeps payload snapshots for retries without leaking them in views and filters history', async () => {
    await createPersonalPushChannel('user-1', { url: 'https://hooks.example.com/a' })
    const [base] = savedChannels()
    const entry = (id: string, event: string, status: 'delivered' | 'failed', withPayload = true) => ({
      id,
      event,
      dedupeKey: id,
      status,
      attempts: 1,
      error: status === 'failed' ? 'boom' : '',
      at: NOW.toISOString(),
      ...(withPayload ? { payload: { summary: id } } : {}),
    })
    mockStored([{
      ...base,
      pending: [],
      history: [
        entry('d-ok', 'daily_plan', 'delivered'),
        entry('d-expired', 'daily_plan', 'failed', false),
        entry('d-failed', 'weekly_review', 'failed'),
      ],
    }])

    const views = await listPersonalPushChannels('user-1')
    expect(views[0].deliveries.map((item) => item.id)).toEqual(['d-failed', 'd-expired', 'd-ok'])
    for (const item of views[0].deliveries) {
      expect(item).not.toHaveProperty('payload')
    }

    const all = await listChannelPushDeliveries('user-1', String(base.id), { limit: 10 })
    expect(all.map((item) => item.id)).toEqual(['d-failed', 'd-expired', 'd-ok'])
    expect(all.map((item) => item.retryable)).toEqual([true, false, false])
    for (const item of all) {
      expect(item).not.toHaveProperty('payload')
    }
    const filtered = await listChannelPushDeliveries('user-1', String(base.id), {
      event: 'weekly_review',
    })
    expect(filtered.map((item) => item.id)).toEqual(['d-failed'])
    const limited = await listChannelPushDeliveries('user-1', String(base.id), { limit: 1 })
    expect(limited.map((item) => item.id)).toEqual(['d-failed'])
    expect(await listChannelPushDeliveries('user-1', 'missing')).toEqual([])
  })

  it('manually retries a failed delivery and clears matching pending entries', async () => {
    await createPersonalPushChannel('user-1', { url: 'https://hooks.example.com/a' })
    const [base] = savedChannels()
    const pendingItem = {
      id: 'd-failed',
      event: 'daily_plan',
      dedupeKey: '2026-12-30',
      payload: { agentId: 'agent-1', summary: '计划' },
      attempts: 1,
      nextAttemptAt: '2026-12-30T09:05:00.000Z',
      createdAt: NOW.toISOString(),
      lastError: '接收端返回 500',
    }
    mockStored([{
      ...base,
      pending: [pendingItem],
      history: [
        {
          id: 'd-ok', event: 'daily_plan', dedupeKey: '2026-12-29', status: 'delivered',
          attempts: 1, error: '', at: NOW.toISOString(), payload: { agentId: 'agent-1' },
        },
        {
          id: 'd-failed', event: 'daily_plan', dedupeKey: '2026-12-30', status: 'failed',
          attempts: 1, error: '接收端返回 500', at: NOW.toISOString(), payload: pendingItem.payload,
        },
      ],
    }])

    mocks.isQuietHours.mockReturnValue(true)
    const fetchMock = vi.fn().mockResolvedValueOnce({ ok: true, status: 200 })
    vi.stubGlobal('fetch', fetchMock)

    const result = await retryPersonalPushDelivery('user-1', String(base.id), 'd-failed', NOW)

    expect(result).toEqual({ ok: true, delivered: true })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [after] = savedChannels()
    expect(after.pending).toEqual([])
    expect(after.sentKeys).toEqual(['daily_plan:2026-12-30'])

    mockStored([after])
    expect(await retryPersonalPushDelivery('user-1', String(base.id), 'missing', NOW)).toEqual({
      ok: false,
      reason: 'not_found',
    })
    expect(await retryPersonalPushDelivery('user-1', String(base.id), 'd-ok', NOW)).toEqual({
      ok: false,
      reason: 'already_delivered',
    })
  })

  it('refuses manual retry when the channel is disabled or payload is missing', async () => {
    await createPersonalPushChannel('user-1', { url: 'https://hooks.example.com/a' })
    const [base] = savedChannels()
    const historyEntry = {
      id: 'd-failed', event: 'daily_plan', dedupeKey: '2026-12-30', status: 'failed',
      attempts: 5, error: '接收端返回 500', at: NOW.toISOString(),
    }
    mockStored([{ ...base, enabled: false, pending: [], history: [historyEntry] }])
    expect(await retryPersonalPushDelivery('user-1', String(base.id), 'd-failed', NOW)).toEqual({
      ok: false,
      reason: 'disabled',
    })

    mockStored([{ ...base, enabled: true, pending: [], history: [historyEntry] }])
    expect(await retryPersonalPushDelivery('user-1', String(base.id), 'd-failed', NOW)).toEqual({
      ok: false,
      reason: 'expired',
    })
  })
})
