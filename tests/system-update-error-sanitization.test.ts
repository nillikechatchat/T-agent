import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  checkUpdate: vi.fn(),
  performUpdate: vi.fn(),
  loggerError: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/updater', () => ({
  checkUpdate: mocks.checkUpdate,
  performUpdate: mocks.performUpdate,
}))
vi.mock('@/lib/logger', () => ({ logger: { error: mocks.loggerError } }))

import { GET as checkUpdateRoute } from '@/app/api/system/update/check/route'
import { POST as performUpdateRoute } from '@/app/api/system/update/perform/route'

describe('system update error sanitization', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'admin-1', role: 'admin' })
  })

  it('sanitizes check update errors', async () => {
    mocks.checkUpdate.mockRejectedValue(new Error('fatal: repository https://token@git.example.com denied'))
    const res = await checkUpdateRoute(new NextRequest('http://localhost/api/system/update/check'))
    expect(res.status).toBe(500)
    const body = await res.json()
    expect(body.error).toBe('检查更新失败，请稍后重试')
    expect(JSON.stringify(body)).not.toContain('token@git.example.com')
    expect(mocks.loggerError).toHaveBeenCalled()
  })

  it('sanitizes perform update stream errors', async () => {
    mocks.performUpdate.mockRejectedValue(new Error('/root/.ssh/id_rsa permission denied'))
    const res = await performUpdateRoute(new NextRequest('http://localhost/api/system/update/perform', { method: 'POST' }))
    const text = await res.text()
    expect(text).toContain('更新异常，请查看服务端日志或稍后重试')
    expect(text).not.toContain('id_rsa')
    expect(mocks.loggerError).toHaveBeenCalled()
  })
})
