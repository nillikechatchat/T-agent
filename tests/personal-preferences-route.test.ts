import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
const prefsLib = vi.hoisted(() => ({
  exportPersonalPreferences: vi.fn(),
  importPersonalPreferences: vi.fn(),
  normalizePersonalPreferencesPayload: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => sessionGuard)
vi.mock('@/lib/personal-preferences', () => prefsLib)

import { GET, PUT } from '@/app/api/personal/preferences/route'

function request(body?: unknown) {
  return new NextRequest('http://localhost/api/personal/preferences', {
    method: body === undefined ? 'GET' : 'PUT',
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}

describe('personal preferences route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionGuard.requireSession.mockResolvedValue({ ok: true, userId: 'user-1' })
    prefsLib.exportPersonalPreferences.mockResolvedValue({
      version: 1,
      exportedAt: '2026-12-30T09:00:00.000Z',
      preferences: {},
    })
    prefsLib.normalizePersonalPreferencesPayload.mockImplementation(() => ({ quietHours: {} }))
    prefsLib.importPersonalPreferences.mockResolvedValue({
      imported: ['personal.quietHours'],
      skipped: [],
    })
  })

  it('requires a session for both methods', async () => {
    sessionGuard.requireSession.mockResolvedValue({
      ok: false,
      response: new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 }),
    })
    expect((await GET(request())).status).toBe(401)
    expect((await PUT(request({ quietHours: {} }))).status).toBe(401)
    expect(prefsLib.exportPersonalPreferences).not.toHaveBeenCalled()
  })

  it('exports preferences for the current user', async () => {
    const response = await GET(request())
    expect(response.status).toBe(200)
    expect(prefsLib.exportPersonalPreferences).toHaveBeenCalledWith('user-1')
  })

  it('rejects non-object import bodies', async () => {
    prefsLib.normalizePersonalPreferencesPayload.mockImplementationOnce(() => null)
    const response = await PUT(request({ quietHours: {} }))
    expect(response.status).toBe(400)
    expect(prefsLib.importPersonalPreferences).not.toHaveBeenCalled()
  })

  it('rejects payloads without any known field', async () => {
    prefsLib.normalizePersonalPreferencesPayload.mockImplementationOnce(() => ({}))
    const response = await PUT(request({ unknown: true }))
    expect(response.status).toBe(400)
    expect(prefsLib.importPersonalPreferences).not.toHaveBeenCalled()
  })

  it('imports from a nested export file', async () => {
    const response = await PUT(request({
      version: 1,
      exportedAt: '2026-12-30T09:00:00.000Z',
      preferences: { quietHours: { enabled: true } },
    }))
    expect(response.status).toBe(200)
    expect(prefsLib.normalizePersonalPreferencesPayload).toHaveBeenCalledWith({
      quietHours: { enabled: true },
    })
    expect(prefsLib.importPersonalPreferences).toHaveBeenCalledWith('user-1', { quietHours: {} })
    expect(await response.json()).toEqual({ imported: ['personal.quietHours'], skipped: [] })
  })

  it('imports a bare preferences object too', async () => {
    await PUT(request({ quietHours: { enabled: true } }))
    expect(prefsLib.normalizePersonalPreferencesPayload).toHaveBeenCalledWith({
      quietHours: { enabled: true },
    })
  })
})
