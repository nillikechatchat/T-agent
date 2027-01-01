import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  installPlugin: vi.fn(),
  uninstallPlugin: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/plugin-market', () => ({
  getAvailablePlugins: vi.fn(async () => []),
  installPlugin: mocks.installPlugin,
  uninstallPlugin: mocks.uninstallPlugin,
}))

import { POST } from '@/app/api/plugins/route'

const request = (body: unknown) => new NextRequest('http://localhost/api/plugins', {
  method: 'POST',
  body: typeof body === 'string' ? body : JSON.stringify(body),
  headers: { 'Content-Type': 'application/json' },
})

describe('POST /api/plugins validation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'admin-1', role: 'admin' })
    mocks.installPlugin.mockResolvedValue({ ok: true })
    mocks.uninstallPlugin.mockResolvedValue({ ok: true })
  })

  it('rejects non-string pluginId and invalid actions', async () => {
    expect((await POST(request({ action: 'install', pluginId: 123 }))).status).toBe(400)
    expect((await POST(request({ action: 'delete', pluginId: 'p1' }))).status).toBe(400)
    expect((await POST(request('{bad'))).status).toBe(400)
    expect(mocks.installPlugin).not.toHaveBeenCalled()
    expect(mocks.uninstallPlugin).not.toHaveBeenCalled()
  })

  it('trims pluginId and dispatches install or uninstall', async () => {
    expect((await POST(request({ action: 'install', pluginId: ' p1 ' }))).status).toBe(200)
    expect(mocks.installPlugin).toHaveBeenCalledWith('p1')
    expect((await POST(request({ action: 'uninstall', pluginId: 'p1' }))).status).toBe(200)
    expect(mocks.uninstallPlugin).toHaveBeenCalledWith('p1')
  })

  it('does not leak internal error messages', async () => {
    mocks.installPlugin.mockRejectedValue(new Error('secret path'))
    const res = await POST(request({ action: 'install', pluginId: 'p1' }))
    expect(res.status).toBe(500)
    expect((await res.json()).error).toBe('插件操作失败')
  })
})
