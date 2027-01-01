import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  settingFindUnique: vi.fn(),
  rateLimit: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: { setting: { findUnique: mocks.settingFindUnique } },
}))
vi.mock('@/lib/rate-limit', () => ({ rateLimit: mocks.rateLimit }))

import { GET } from '@/app/api/auth/invite/route'

const ORIGINAL_ENV = { ...process.env }

function request(code?: string) {
  const url = code
    ? `http://localhost/api/auth/invite?code=${encodeURIComponent(code)}`
    : 'http://localhost/api/auth/invite'
  return new NextRequest(url)
}

describe('GET /api/auth/invite', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env = { ...ORIGINAL_ENV, ALLOW_SELF_REGISTRATION: 'true' }
    mocks.rateLimit.mockResolvedValue(null)
  })

  it('邀请制未开启时不暴露校验结果', async () => {
    process.env = { ...ORIGINAL_ENV, ALLOW_SELF_REGISTRATION: 'false' }
    const res = await GET(request('ABCDEF12'))
    expect((await res.json()).valid).toBe(false)
  })

  it('有效邀请码返回校验通过', async () => {
    process.env.REGISTRATION_REQUIRE_INVITE = 'true'
    mocks.settingFindUnique.mockResolvedValue({
      key: 'invite:ABCDEF12',
      value: JSON.stringify({
        createdBy: 'admin',
        maxUses: 5,
        usedCount: 1,
        expiresAt: null,
        note: 'secret',
        createdAt: new Date().toISOString(),
      }),
    })
    const res = await GET(request('abcdef12'))
    const body = await res.json()
    expect(body).toEqual({ valid: true, code: 'ABCDEF12' })
    expect(JSON.stringify(body)).not.toContain('secret')
  })

  it('无效或过期邀请码返回具体原因', async () => {
    process.env.REGISTRATION_REQUIRE_INVITE = 'true'
    mocks.settingFindUnique.mockResolvedValue(null)
    expect((await (await GET(request('NOPE1234'))).json()).valid).toBe(false)

    mocks.settingFindUnique.mockResolvedValue({
      key: 'invite:EXPIRED1',
      value: JSON.stringify({
        createdBy: 'admin',
        maxUses: 1,
        usedCount: 0,
        expiresAt: new Date(Date.now() - 86_400_000).toISOString(),
        createdAt: new Date().toISOString(),
      }),
    })
    const body = await (await GET(request('EXPIRED1'))).json()
    expect(body.valid).toBe(false)
    expect(body.reason).toContain('过期')
  })
})
