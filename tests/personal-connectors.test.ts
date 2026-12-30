import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  findMany: vi.fn(),
  findFirst: vi.fn(),
  findUnique: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
  upsertInboxItem: vi.fn(),
  agentFindUnique: vi.fn(),
  recordConnectorSyncHistory: vi.fn(),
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
    agent: { findUnique: mocks.agentFindUnique },
  },
}))
vi.mock('@/lib/personal-inbox', () => ({
  upsertInboxItem: mocks.upsertInboxItem,
}))
vi.mock('@/lib/personal-connector-history', () => ({
  recordConnectorSyncHistory: mocks.recordConnectorSyncHistory,
}))

import { decryptApiKey, encryptApiKey } from '@/lib/crypto'
import {
  connectorRetryDelayMs,
  createPersonalConnector,
  needsTokenRefresh,
  parseICalendar,
  parseEmailFeed,
  refreshConnectorAccessToken,
  syncDuePersonalConnectors,
  syncPersonalConnector,
  type ConnectorConfig,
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
    mocks.agentFindUnique.mockResolvedValue({ createdBy: 'user-1' })
    mocks.recordConnectorSyncHistory.mockResolvedValue(undefined)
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
    expect(mocks.agentFindUnique).toHaveBeenCalledWith({
      where: { id: 'personal-1' },
      select: { createdBy: true },
    })
    expect(mocks.recordConnectorSyncHistory).toHaveBeenCalledWith('user-1', expect.objectContaining({
      agentId: 'personal-1',
      connectorId: 'connector-1',
      connectorName: '工作日历',
      connectorType: 'ical',
      status: 'ok',
      imported: 2,
      error: '',
      at: NOW.toISOString(),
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
    expect(mocks.recordConnectorSyncHistory).toHaveBeenCalledWith('user-1', expect.objectContaining({
      connectorId: 'connector-1',
      status: 'error',
      imported: 0,
      error: '日历服务器返回 500',
      at: NOW.toISOString(),
    }))
    vi.unstubAllGlobals()
  })

  it('keeps sync successful when history recording fails', async () => {
    mocks.findUnique.mockResolvedValue({
      id: 'connector-1',
      agentId: 'personal-1',
      name: '工作日历',
      type: 'ical',
      enabled: true,
      configEnc: encryptApiKey(JSON.stringify({ url: 'https://calendar.example.com/feed.ics' })),
    })
    mocks.recordConnectorSyncHistory.mockRejectedValue(new Error('preference store down'))
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, text: async () => ICS }))

    const result = await syncPersonalConnector('connector-1', NOW)

    expect(result).toEqual(expect.objectContaining({ status: 'ok', imported: 2 }))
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
      where: expect.objectContaining({ enabled: true, type: { in: ['ical', 'email', 'mcp'] } }),
      take: 20,
    }))
    vi.unstubAllGlobals()
  })

  it('computes exponential retry delays capped at six hours', () => {
    expect(connectorRetryDelayMs(1)).toBe(15 * 60_000)
    expect(connectorRetryDelayMs(2)).toBe(30 * 60_000)
    expect(connectorRetryDelayMs(3)).toBe(60 * 60_000)
    expect(connectorRetryDelayMs(6)).toBe(6 * 60 * 60_000)
    expect(connectorRetryDelayMs(40)).toBe(6 * 60 * 60_000)
  })

  it('uses the stored cursor for incremental MCP pulls and advances it', async () => {
    mocks.findUnique.mockResolvedValue({
      id: 'connector-mcp',
      agentId: 'personal-1',
      name: 'MCP 邮箱',
      type: 'mcp',
      enabled: true,
      configEnc: encryptApiKey(JSON.stringify({
        url: 'https://mcp.example.com/mcp',
        token: '',
        mcpTool: 'list_inbox',
        cursor: '2026-12-29T08:00:00.000Z',
      })),
    })
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(
        JSON.stringify({ jsonrpc: '2.0', id: 1, result: {} }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      ))
      .mockResolvedValueOnce(new Response(null, { status: 202 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        result: {
          content: [{
            type: 'text',
            text: JSON.stringify({
              messages: [{
                id: 'mcp-msg-2',
                subject: '增量邮件',
                date: '2026-12-30T08:30:00.000Z',
              }],
            }),
          }],
        },
      }), { status: 200, headers: { 'content-type': 'application/json' } }))
    vi.stubGlobal('fetch', fetchMock)

    const result = await syncPersonalConnector('connector-mcp', NOW)

    expect(result).toEqual({ status: 'ok', imported: 1 })
    const toolCall = JSON.parse(fetchMock.mock.calls[2][1].body)
    expect(toolCall.params).toEqual({
      name: 'list_inbox',
      arguments: { since: '2026-12-29T08:00:00.000Z' },
    })
    const persistedCall = mocks.update.mock.calls.find((call) => call[0].data?.configEnc)
    expect(persistedCall).toBeDefined()
    const persisted = JSON.parse(decryptApiKey(persistedCall![0].data.configEnc))
    expect(persisted.cursor).toBe('2026-12-30T08:30:00.000Z')
    expect(persisted.syncFailures).toBe(0)
    expect(persisted.nextRetryAt).toBe('')
    vi.unstubAllGlobals()
  })

  it('records failure backoff and skips connectors until the retry time', async () => {
    const failingConfig = encryptApiKey(JSON.stringify({
      url: 'https://mail-gateway.example.com/messages',
    }))
    mocks.findUnique.mockResolvedValue({
      id: 'connector-email',
      agentId: 'personal-1',
      name: '工作邮箱',
      type: 'email',
      enabled: true,
      configEnc: failingConfig,
    })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503 }))

    const result = await syncPersonalConnector('connector-email', NOW)

    expect(result.status).toBe('error')
    const persistedCall = mocks.update.mock.calls.find((call) => call[0].data?.configEnc)
    expect(persistedCall).toBeDefined()
    const persisted = JSON.parse(decryptApiKey(persistedCall![0].data.configEnc))
    expect(persisted.syncFailures).toBe(1)
    expect(persisted.nextRetryAt).toBe(new Date(NOW.getTime() + 15 * 60_000).toISOString())

    mocks.findMany.mockResolvedValue([{ id: 'connector-email', configEnc: persistedCall![0].data.configEnc }])
    const skipped = await syncDuePersonalConnectors(NOW)
    expect(skipped).toEqual([])
    vi.unstubAllGlobals()
  })

  it('clears backoff state after a successful sync', async () => {
    mocks.findUnique.mockResolvedValue({
      id: 'connector-email',
      agentId: 'personal-1',
      name: '工作邮箱',
      type: 'email',
      enabled: true,
      configEnc: encryptApiKey(JSON.stringify({
        url: 'https://mail-gateway.example.com/messages',
        syncFailures: 2,
        nextRetryAt: '2026-12-30T10:00:00.000Z',
      })),
    })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      text: async () => JSON.stringify({ messages: [] }),
    }))

    const result = await syncPersonalConnector('connector-email', NOW)

    expect(result).toEqual({ status: 'ok', imported: 0 })
    const persistedCall = mocks.update.mock.calls.find((call) => call[0].data?.configEnc)
    expect(persistedCall).toBeDefined()
    const persisted = JSON.parse(decryptApiKey(persistedCall![0].data.configEnc))
    expect(persisted.syncFailures).toBe(0)
    expect(persisted.nextRetryAt).toBe('')
    vi.unstubAllGlobals()
  })

  it('parses an email feed and drops messages without ids', () => {
    const messages = parseEmailFeed(JSON.stringify({
      messages: [
        {
          id: 'msg-1',
          subject: '季度评审邀请',
          from: 'boss@example.com',
          to: 'me@example.com',
          date: '2026-12-30T08:00:00.000Z',
          snippet: '请确认评审时间',
          body: '完整正文',
          unread: true,
        },
        { subject: '缺少 id 的邮件' },
      ],
    }))

    expect(messages).toHaveLength(1)
    expect(messages[0]).toEqual(expect.objectContaining({
      id: 'msg-1',
      subject: '季度评审邀请',
      from: 'boss@example.com',
      unread: true,
    }))
    expect(messages[0].date?.toISOString()).toBe('2026-12-30T08:00:00.000Z')
  })

  it('syncs email messages into the unified inbox with bearer token', async () => {
    mocks.findUnique.mockResolvedValue({
      id: 'connector-email',
      agentId: 'personal-1',
      name: '工作邮箱',
      type: 'email',
      enabled: true,
      configEnc: encryptApiKey(JSON.stringify({
        url: 'https://mail-gateway.example.com/messages',
        token: 'mail-token',
      })),
    })
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => JSON.stringify({
        messages: [
          {
            id: 'msg-1',
            subject: '季度评审邀请',
            from: 'boss@example.com',
            to: 'me@example.com',
            date: '2026-12-30T08:00:00.000Z',
            snippet: '请确认评审时间',
            body: '完整正文',
            unread: true,
          },
        ],
      }),
    })
    vi.stubGlobal('fetch', fetchMock)

    const result = await syncPersonalConnector('connector-email', NOW)

    expect(result.status).toBe('ok')
    expect(result.imported).toBe(1)
    expect(fetchMock).toHaveBeenCalledWith(
      'https://mail-gateway.example.com/messages',
      expect.objectContaining({
        redirect: 'error',
        headers: expect.objectContaining({ authorization: 'Bearer mail-token' }),
      })
    )
    expect(mocks.upsertInboxItem).toHaveBeenCalledWith(expect.objectContaining({
      agentId: 'personal-1',
      source: 'email',
      externalId: 'connector-email:msg-1',
      kind: 'message',
      title: '季度评审邀请',
      priority: 'high',
      sender: 'boss@example.com',
    }))
    expect(mocks.update).toHaveBeenLastCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'idle', lastSyncAt: NOW }),
    }))
    vi.unstubAllGlobals()
  })

  it('records an error when the email source fails', async () => {
    mocks.findUnique.mockResolvedValue({
      id: 'connector-email',
      agentId: 'personal-1',
      name: '工作邮箱',
      type: 'email',
      enabled: true,
      configEnc: encryptApiKey(JSON.stringify({ url: 'https://mail-gateway.example.com/messages' })),
    })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503 }))

    const result = await syncPersonalConnector('connector-email', NOW)

    expect(result).toEqual(expect.objectContaining({ status: 'error' }))
    expect(mocks.update).toHaveBeenLastCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'error', lastError: '邮件源返回 503' }),
    }))
    vi.unstubAllGlobals()
  })

  function oauthConfig(overrides: Partial<ConnectorConfig> = {}): ConnectorConfig {
    return {
      url: 'https://mail-gateway.example.com/messages',
      token: 'old-token',
      refreshToken: 'refresh-1',
      tokenEndpoint: 'https://oauth.example.com/token',
      clientId: 'client-id',
      clientSecret: 'client-secret',
      expiresAt: '2026-12-30T08:00:00.000Z',
      mcpTool: '',
      cursor: '',
      syncFailures: 0,
      nextRetryAt: '',
      ...overrides,
    }
  }

  it('decides when an OAuth token needs refreshing', () => {
    expect(needsTokenRefresh(oauthConfig(), NOW)).toBe(true)
    expect(needsTokenRefresh(oauthConfig({ expiresAt: '2026-12-30T12:00:00.000Z' }), NOW)).toBe(false)
    expect(needsTokenRefresh(oauthConfig({ expiresAt: '' }), NOW)).toBe(false)
    expect(needsTokenRefresh(oauthConfig({ refreshToken: '' }), NOW)).toBe(false)
    expect(needsTokenRefresh(oauthConfig({ tokenEndpoint: '' }), NOW)).toBe(false)
  })

  it('exchanges a refresh token and keeps rotated credentials', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => JSON.stringify({
        access_token: 'new-token',
        expires_in: 3600,
        refresh_token: 'refresh-2',
      }),
    })
    vi.stubGlobal('fetch', fetchMock)

    const next = await refreshConnectorAccessToken(oauthConfig(), NOW)

    expect(next.token).toBe('new-token')
    expect(next.refreshToken).toBe('refresh-2')
    expect(next.expiresAt).toBe(new Date(NOW.getTime() + 3_600_000).toISOString())
    expect(next.url).toBe(oauthConfig().url)
    const [endpoint, init] = fetchMock.mock.calls[0]
    expect(endpoint).toBe('https://oauth.example.com/token')
    expect(init.method).toBe('POST')
    expect(init.headers).toMatchObject({ 'content-type': 'application/x-www-form-urlencoded' })
    const params = new URLSearchParams(init.body as string)
    expect(params.get('grant_type')).toBe('refresh_token')
    expect(params.get('refresh_token')).toBe('refresh-1')
    expect(params.get('client_id')).toBe('client-id')
    expect(params.get('client_secret')).toBe('client-secret')
    vi.unstubAllGlobals()
  })

  it('fails refresh when the token endpoint rejects the request', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 400 }))
    await expect(refreshConnectorAccessToken(oauthConfig(), NOW)).rejects.toThrow('tokenEndpoint 返回 400')
    vi.unstubAllGlobals()
  })

  it('refreshes an expiring email token before syncing and persists it', async () => {
    mocks.findUnique.mockResolvedValue({
      id: 'connector-email',
      agentId: 'personal-1',
      name: '工作邮箱',
      type: 'email',
      enabled: true,
      configEnc: encryptApiKey(JSON.stringify(oauthConfig())),
    })
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        text: async () => JSON.stringify({ access_token: 'new-token', expires_in: 3600 }),
      })
      .mockResolvedValueOnce({
        ok: true,
        text: async () => JSON.stringify({ messages: [] }),
      })
    vi.stubGlobal('fetch', fetchMock)

    const result = await syncPersonalConnector('connector-email', NOW)

    expect(result.status).toBe('ok')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls[0][0]).toBe('https://oauth.example.com/token')
    expect(fetchMock.mock.calls[1][0]).toBe('https://mail-gateway.example.com/messages')
    expect(fetchMock.mock.calls[1][1]).toMatchObject({
      headers: expect.objectContaining({ authorization: 'Bearer new-token' }),
    })
    const persistedCall = mocks.update.mock.calls.find((call) => call[0].data?.configEnc)
    expect(persistedCall).toBeDefined()
    const persisted = JSON.parse(decryptApiKey(persistedCall![0].data.configEnc))
    expect(persisted.token).toBe('new-token')
    expect(persisted.refreshToken).toBe('refresh-1')
    expect(persisted.expiresAt).toBe(new Date(NOW.getTime() + 3_600_000).toISOString())
    vi.unstubAllGlobals()
  })

  it('records a refresh failure and keeps the existing config', async () => {
    mocks.findUnique.mockResolvedValue({
      id: 'connector-email',
      agentId: 'personal-1',
      name: '工作邮箱',
      type: 'email',
      enabled: true,
      configEnc: encryptApiKey(JSON.stringify(oauthConfig())),
    })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 401 }))

    const result = await syncPersonalConnector('connector-email', NOW)

    expect(result).toEqual(expect.objectContaining({ status: 'error' }))
    expect(mocks.update).toHaveBeenLastCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'error', lastError: 'tokenEndpoint 返回 401' }),
    }))
    const persistedCall = mocks.update.mock.calls.find((call) => call[0].data?.configEnc)
    expect(persistedCall).toBeDefined()
    const persisted = JSON.parse(decryptApiKey(persistedCall![0].data.configEnc))
    expect(persisted.token).toBe('old-token')
    expect(persisted.syncFailures).toBe(1)
    vi.unstubAllGlobals()
  })

  it('stores the default MCP tool name when creating an MCP connector', async () => {
    await createPersonalConnector({
      agentId: 'personal-1',
      name: 'MCP 邮箱',
      url: 'https://mcp.example.com/mcp',
      type: 'mcp',
      token: 'mcp-token',
    })

    const created = mocks.create.mock.calls[0][0].data
    expect(created.type).toBe('mcp')
    const config = JSON.parse(decryptApiKey(created.configEnc))
    expect(config.url).toBe('https://mcp.example.com/mcp')
    expect(config.token).toBe('mcp-token')
    expect(config.mcpTool).toBe('list_messages')
  })

  it('syncs emails through an MCP email tool into the unified inbox', async () => {
    mocks.findUnique.mockResolvedValue({
      id: 'connector-mcp',
      agentId: 'personal-1',
      name: 'MCP 邮箱',
      type: 'mcp',
      enabled: true,
      configEnc: encryptApiKey(JSON.stringify({
        url: 'https://mcp.example.com/mcp',
        token: 'mcp-token',
        mcpTool: 'list_inbox',
      })),
    })
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(
        JSON.stringify({ jsonrpc: '2.0', id: 1, result: { protocolVersion: '2025-03-26' } }),
        { status: 200, headers: { 'content-type': 'application/json', 'mcp-session-id': 'sess-1' } }
      ))
      .mockResolvedValueOnce(new Response(null, { status: 202 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        result: {
          content: [{
            type: 'text',
            text: JSON.stringify({
              messages: [{
                id: 'mcp-msg-1',
                subject: 'MCP 同步邮件',
                from: 'mcp@example.com',
                to: 'me@example.com',
                date: '2026-12-30T08:00:00.000Z',
                snippet: '来自 MCP 的摘要',
                body: '来自 MCP 的正文',
                unread: true,
              }],
            }),
          }],
        },
      }), { status: 200, headers: { 'content-type': 'application/json' } }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)

    const result = await syncPersonalConnector('connector-mcp', NOW)

    expect(result).toEqual({ status: 'ok', imported: 1 })
    const toolCall = JSON.parse(fetchMock.mock.calls[2][1].body)
    expect(toolCall.method).toBe('tools/call')
    expect(toolCall.params).toEqual({ name: 'list_inbox', arguments: {} })
    expect(fetchMock.mock.calls[2][1].headers['mcp-session-id']).toBe('sess-1')
    expect(mocks.upsertInboxItem).toHaveBeenCalledWith(expect.objectContaining({
      agentId: 'personal-1',
      source: 'email',
      externalId: 'connector-mcp:mcp-msg-1',
      kind: 'message',
      title: 'MCP 同步邮件',
      priority: 'high',
      sender: 'mcp@example.com',
    }))
    expect(mocks.recordConnectorSyncHistory).toHaveBeenCalledWith('user-1', expect.objectContaining({
      connectorType: 'mcp',
      status: 'ok',
      imported: 1,
    }))
    vi.unstubAllGlobals()
  })

  it('records an error when the MCP email tool fails', async () => {
    mocks.findUnique.mockResolvedValue({
      id: 'connector-mcp',
      agentId: 'personal-1',
      name: 'MCP 邮箱',
      type: 'mcp',
      enabled: true,
      configEnc: encryptApiKey(JSON.stringify({
        url: 'https://mcp.example.com/mcp',
        token: '',
        mcpTool: '',
      })),
    })
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(
        JSON.stringify({ jsonrpc: '2.0', id: 1, result: {} }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      ))
      .mockResolvedValueOnce(new Response(null, { status: 202 }))
      .mockResolvedValueOnce(new Response(
        JSON.stringify({ jsonrpc: '2.0', id: 2, result: { isError: true, content: [] } }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      ))
    vi.stubGlobal('fetch', fetchMock)

    const result = await syncPersonalConnector('connector-mcp', NOW)

    expect(result).toEqual(expect.objectContaining({ status: 'error' }))
    expect((result as { error?: string }).error).toContain('list_messages')
    const toolCall = JSON.parse(fetchMock.mock.calls[2][1].body)
    expect(toolCall.params).toEqual({ name: 'list_messages', arguments: {} })
    expect(mocks.update).toHaveBeenLastCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'error' }),
    }))
    vi.unstubAllGlobals()
  })
})
