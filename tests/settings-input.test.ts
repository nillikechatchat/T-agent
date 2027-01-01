import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { validateSettingsInput } from '@/lib/settings-input'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
vi.mock('@/lib/session-guard', () => sessionGuard)

import { PUT as putSettings } from '@/app/api/settings/route'

const adminSession = { ok: true, userId: 'admin-1', role: 'admin' }

function request(body: unknown) {
  return new NextRequest('http://localhost/api/settings', {
    method: 'PUT',
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

describe('settings input validation', () => {
  it('accepts valid settings payload', () => {
    expect(validateSettingsInput({
      'general.theme': 'dark',
      'agent.defaultTemperature': '0.7',
      'data.maxResults': '30',
      'notify.taskDone': 'true',
    }).ok).toBe(true)
  })

  it.each([
    [{ 'general.theme': 'neon' }, 'general.theme 必须是 light、dark 或 system'],
    [{ 'agent.defaultTemperature': '5' }, 'agent.defaultTemperature 必须是 0 到 2 之间的数字'],
    [{ 'agent.defaultTemperature': 'NaN' }, 'agent.defaultTemperature 必须是 0 到 2 之间的数字'],
    [{ 'data.maxResults': '0' }, 'data.maxResults 必须是 1 到 100 之间的整数'],
    [{ 'data.maxResults': '10.5' }, 'data.maxResults 必须是 1 到 100 之间的整数'],
    [{ 'notify.error': 'yes' }, 'notify.error 必须是 true 或 false'],
    [{ 'general.defaultModel': 123 }, '配置项 general.defaultModel 的值必须是字符串'],
    [{ 'general.defaultModel': 'x'.repeat(201) }, 'general.defaultModel 过长'],
  ])('rejects invalid setting %#', (payload, expected) => {
    const result = validateSettingsInput(payload)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toBe(expected)
  })
})

describe('PUT /api/settings', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionGuard.requireSession.mockResolvedValue(adminSession)
    vi.mocked(db.setting.findMany).mockResolvedValue([
      { key: 'general.defaultModel', value: '', category: 'general', secret: false },
      { key: 'general.theme', value: 'dark', category: 'general', secret: false },
      { key: 'agent.defaultTemperature', value: '0.7', category: 'agent', secret: false },
      { key: 'data.maxResults', value: '30', category: 'data', secret: false },
      { key: 'notify.taskDone', value: 'true', category: 'notify', secret: false },
      { key: 'notify.error', value: 'true', category: 'notify', secret: false },
    ] as never)
    vi.mocked(db.setting.upsert).mockResolvedValue({} as never)
  })

  it('rejects array settings body', async () => {
    const res = await putSettings(request({ settings: [] }))
    expect(res.status).toBe(400)
    expect(db.setting.upsert).not.toHaveBeenCalled()
  })

  it('rejects out-of-range temperature', async () => {
    const res = await putSettings(request({ settings: { 'agent.defaultTemperature': '99' } }))
    expect(res.status).toBe(400)
    expect(db.setting.upsert).not.toHaveBeenCalled()
  })
})
