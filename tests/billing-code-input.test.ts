import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { isValidRedeemCode, normalizeRedeemCode } from '@/lib/billing-code-input'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
const invites = vi.hoisted(() => ({ setInviteCodeDisabled: vi.fn() }))
const promos = vi.hoisted(() => ({ createPromoCode: vi.fn(), setPromoCodeDisabled: vi.fn() }))
const billing = vi.hoisted(() => ({ getBillingPlans: vi.fn(() => []) }))

vi.mock('@/lib/session-guard', () => sessionGuard)
vi.mock('@/lib/invites', () => invites)
vi.mock('@/lib/promo-codes', () => promos)
vi.mock('@/lib/billing', () => billing)

import { PATCH as patchInvite } from '@/app/api/admin/invites/route'
import { POST as createPromo, PATCH as patchPromo } from '@/app/api/admin/promos/route'

const adminSession = { ok: true, userId: 'admin-1', role: 'admin' }

function request(path: string, body: unknown) {
  return new NextRequest(`http://localhost${path}`, {
    method: path.includes('/promos') && !path.endsWith('/promos') ? 'PATCH' : 'POST',
    body: JSON.stringify(body),
  })
}

describe('billing code validation', () => {
  it('accepts standard codes and normalizes case', () => {
    expect(isValidRedeemCode('INVITE-2027_AB')).toBe(true)
    expect(normalizeRedeemCode(' invite-1 ')).toBe('INVITE-1')
  })

  it.each([
    ['', false], ['bad code', false], ['<script>', false], ['x'.repeat(65), false], [123, false],
  ])('rejects %#', (value, expected) => {
    expect(isValidRedeemCode(value)).toBe(expected)
  })
})

describe('admin invite and promo routes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionGuard.requireSession.mockResolvedValue(adminSession)
  })

  it('rejects non-integer maxUses on invite creation', async () => {
    const { POST: createInvite } = await import('@/app/api/admin/invites/route')
    const res = await createInvite(request('/api/admin/invites', { maxUses: 1.5 }))
    expect(res.status).toBe(400)
  })

  it('rejects malformed codes before touching storage', async () => {
    const badInvite = await patchInvite(request('/api/admin/invites', {
      code: 'bad\ncode', disabled: true,
    }))
    expect(badInvite.status).toBe(400)
    expect(invites.setInviteCodeDisabled).not.toHaveBeenCalled()

    const badPromo = await patchPromo(request('/api/admin/promos/x', {
      code: '<script>', disabled: false,
    }))
    expect(badPromo.status).toBe(400)
    expect(promos.setPromoCodeDisabled).not.toHaveBeenCalled()
  })

  it('masks internal errors on promo creation', async () => {
    promos.createPromoCode.mockRejectedValue(new Error('SQLITE_BUSY /secret/db'))
    const res = await createPromo(request('/api/admin/promos', {
      code: 'SAVE20', type: 'percent', value: 20,
    }))
    expect(res.status).toBe(400)
    expect((await res.json()).error).not.toContain('secret')
  })
})
