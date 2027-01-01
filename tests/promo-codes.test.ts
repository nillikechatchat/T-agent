import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  settingFindUnique: vi.fn(),
  settingFindMany: vi.fn(),
  settingCreate: vi.fn(),
  settingUpdate: vi.fn(),
  settingUpdateMany: vi.fn(),
  settingUpsert: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    setting: {
      findUnique: mocks.settingFindUnique,
      findMany: mocks.settingFindMany,
      create: mocks.settingCreate,
      update: mocks.settingUpdate,
      updateMany: mocks.settingUpdateMany,
      upsert: mocks.settingUpsert,
    },
  },
}))

import {
  PROMO_KEY_PREFIX,
  PROMO_REDEMPTION_KEY_PREFIX,
  applyPromoUsage,
  calculatePromoDiscount,
  createPromoCode,
  getPromoCode,
  isPromoUsable,
  isStripeNativePromo,
  listPromoCodes,
  listUserPromoRedemptions,
  normalizePromoCode,
  redeemPromoCode,
  setPromoCodeDisabled,
  validatePromoCode,
} from '@/lib/promo-codes'

function promoRecord(overrides: Record<string, unknown> = {}): import('@/lib/promo-codes').PromoCodeRecord {
  return {
    code: 'LAUNCH20',
    createdBy: 'admin-1',
    type: 'percent' as const,
    value: 20,
    maxUses: 2,
    usedCount: 0,
    expiresAt: null,
    note: '',
    createdAt: '2027-01-01T00:00:00.000Z',
    ...overrides,
  } as import('@/lib/promo-codes').PromoCodeRecord
}

describe('promo codes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('calculates percent and fixed discounts with Stripe-native detection', () => {
    expect(normalizePromoCode(' launch20 ')).toBe('LAUNCH20')
    const percent = promoRecord()
    expect(calculatePromoDiscount(percent, 99)).toEqual({
      discountCny: 19.8,
      finalCny: 79.2,
      stripePercentOff: 20,
    })
    expect(isStripeNativePromo(percent)).toBe(true)
    const fixed = promoRecord({ type: 'fixed', value: 30 })
    expect(calculatePromoDiscount(fixed, 20)).toEqual({ discountCny: 20, finalCny: 0 })
    expect(calculatePromoDiscount(fixed, 99)).toEqual({ discountCny: 30, finalCny: 69 })
    expect(isStripeNativePromo(fixed)).toBe(true)
  })

  it('validates expiration, usage limit, disabled state, plan scope and self-redemption', () => {
    const now = new Date('2027-01-10T00:00:00.000Z')
    expect(isPromoUsable(promoRecord(), { now })).toEqual({ ok: true })
    expect(isPromoUsable(promoRecord({ disabled: true }), { now }).ok).toBe(false)
    expect(isPromoUsable(promoRecord({ usedCount: 2 }), { now }).ok).toBe(false)
    expect(isPromoUsable(promoRecord({ expiresAt: '2027-01-09T00:00:00.000Z' }), { now }).ok).toBe(false)
    expect(isPromoUsable(promoRecord({ planId: 'pro' }), { now, planId: 'free' }).ok).toBe(false)
    expect(isPromoUsable(promoRecord({ planId: 'pro' }), { now, planId: 'pro' }).ok).toBe(true)
    expect(isPromoUsable(promoRecord(), { now, userId: 'admin-1' }).ok).toBe(false)
  })

  it('creates, lists, reads and disables promo codes in Setting', async () => {
    mocks.settingFindUnique.mockResolvedValue(null)
    mocks.settingCreate.mockResolvedValue({})
    const created = await createPromoCode({
      createdBy: 'admin-1',
      code: 'launch20',
      type: 'percent',
      value: 20,
      maxUses: 3,
      expiresAt: new Date('2027-02-01T00:00:00.000Z'),
      note: '首发活动',
    })
    expect(created.code).toBe('LAUNCH20')
    expect(mocks.settingCreate).toHaveBeenCalledWith({
      data: {
        key: `${PROMO_KEY_PREFIX}LAUNCH20`,
        value: expect.stringContaining('"note":"首发活动"'),
        category: 'promo',
      },
    })

    mocks.settingFindMany.mockResolvedValue([
      { key: `${PROMO_KEY_PREFIX}LAUNCH20`, value: JSON.stringify(created) },
      { key: `${PROMO_KEY_PREFIX}BAD`, value: 'not-json' },
    ])
    expect((await listPromoCodes()).map((item) => item.code)).toEqual(['LAUNCH20'])

    mocks.settingFindUnique.mockResolvedValue({ value: JSON.stringify(created) })
    expect((await getPromoCode('launch20'))?.maxUses).toBe(3)

    mocks.settingUpdate.mockResolvedValue({})
    expect((await setPromoCodeDisabled('launch20', true))?.disabled).toBe(true)
    expect(mocks.settingUpdate).toHaveBeenCalledWith({
      where: { key: `${PROMO_KEY_PREFIX}LAUNCH20` },
      data: { value: expect.stringContaining('"disabled":true') },
    })
  })

  it('rejects invalid custom code or duplicate code', async () => {
    await expect(createPromoCode({
      createdBy: 'admin-1', type: 'percent', value: 10, code: 'bad code',
    })).rejects.toThrow('4-32 位')

    mocks.settingFindUnique.mockResolvedValue({ value: '{}' })
    await expect(createPromoCode({
      createdBy: 'admin-1', type: 'percent', value: 10, code: 'DUPCODE',
    })).rejects.toThrow('优惠码已存在')
  })

  it('redeems once per user and increments usage atomically via Setting', async () => {
    const now = new Date('2027-01-10T00:00:00.000Z')
    const record = promoRecord()
    mocks.settingFindUnique
      .mockResolvedValueOnce({ value: JSON.stringify(record) })
      .mockResolvedValueOnce(null)
    await expect(validatePromoCode({ code: 'launch20', userId: 'u1', now })).resolves.toMatchObject({
      ok: true,
      record: { code: 'LAUNCH20' },
    })

    mocks.settingFindUnique
      .mockResolvedValueOnce({ value: JSON.stringify(record) })
      .mockResolvedValueOnce(null)
    mocks.settingUpsert.mockResolvedValue({})
    mocks.settingUpdate.mockResolvedValue({})
    mocks.settingUpdateMany.mockResolvedValue({ count: 1 })
    const redeemed = await redeemPromoCode({ code: 'launch20', userId: 'u1', planId: 'pro', now })
    expect(redeemed).toMatchObject({
      ok: true,
      record: { usedCount: 1 },
      redemption: { code: 'LAUNCH20', userId: 'u1', planId: 'pro' },
    })
    expect(mocks.settingUpsert).toHaveBeenCalledWith({
      where: { key: `${PROMO_REDEMPTION_KEY_PREFIX}u1:LAUNCH20` },
      create: expect.objectContaining({ category: 'promo-redemption' }),
      update: expect.any(Object),
    })
    expect(mocks.settingUpdateMany).toHaveBeenCalledWith({
      where: { key: `${PROMO_KEY_PREFIX}LAUNCH20`, value: expect.stringContaining('"usedCount":0') },
      data: { value: expect.stringContaining('"usedCount":1') },
    })

    mocks.settingFindUnique
      .mockResolvedValueOnce({ value: JSON.stringify(record) })
      .mockResolvedValueOnce({ value: '{}' })
    await expect(redeemPromoCode({ code: 'launch20', userId: 'u1', now })).resolves.toEqual({
      ok: false,
      reason: '该优惠码已兑换过',
    })
  })

  it('lists only the current user redemptions', async () => {
    mocks.settingFindMany.mockResolvedValue([
      {
        key: `${PROMO_REDEMPTION_KEY_PREFIX}u1:LAUNCH20`,
        value: JSON.stringify({ code: 'LAUNCH20', userId: 'u1', redeemedAt: '2027-01-10T00:00:00.000Z' }),
      },
      {
        key: `${PROMO_REDEMPTION_KEY_PREFIX}u2:VIP50`,
        value: JSON.stringify({ code: 'VIP50', userId: 'u2', redeemedAt: '2027-01-10T00:00:00.000Z' }),
      },
      { key: `${PROMO_REDEMPTION_KEY_PREFIX}u1:BAD`, value: 'not-json' },
    ])
    await expect(listUserPromoRedemptions('u1')).resolves.toEqual([
      { code: 'LAUNCH20', userId: 'u1', planId: undefined, redeemedAt: '2027-01-10T00:00:00.000Z' },
    ])
  })

  it('applies promo usage after payment idempotently per user', async () => {
    const record = promoRecord()
    mocks.settingFindUnique
      .mockResolvedValueOnce({ value: JSON.stringify(record) })
      .mockResolvedValueOnce(null)
    mocks.settingUpsert.mockResolvedValue({})
    mocks.settingUpdate.mockResolvedValue({})
    mocks.settingUpdateMany.mockResolvedValue({ count: 1 })
    const first = await applyPromoUsage({ code: 'launch20', userId: 'u1', planId: 'pro' })
    expect(first.applied).toBe(true)
    expect(first.record?.usedCount).toBe(1)

    mocks.settingFindUnique
      .mockResolvedValueOnce({ value: JSON.stringify(record) })
      .mockResolvedValueOnce({ value: '{}' })
    const second = await applyPromoUsage({ code: 'launch20', userId: 'u1', planId: 'pro' })
    expect(second.applied).toBe(false)
    expect(mocks.settingUpdateMany).toHaveBeenCalledTimes(1)
  })

  it('does not exceed maxUses under concurrent redemption races', async () => {
    const record = promoRecord({ maxUses: 1, usedCount: 0 })
    let stored = JSON.stringify(record)
    let winner = ''
    mocks.settingFindUnique.mockImplementation(async ({ where }: { where: { key: string } }) => {
      if (where.key.startsWith(PROMO_REDEMPTION_KEY_PREFIX)) return null
      return { value: stored }
    })
    mocks.settingUpdateMany.mockImplementation(async ({ where, data }: {
      where: { key: string; value: string }; data: { value: string }
    }) => {
      if (where.key === `${PROMO_KEY_PREFIX}LAUNCH20` && where.value === JSON.stringify({ ...JSON.parse(stored), createdAt: JSON.parse(stored).createdAt, disabled: false })) {
        stored = data.value
        winner = JSON.parse(data.value).lastUsedAt
        return { count: 1 }
      }
      return { count: 0 }
    })
    mocks.settingUpsert.mockImplementation(async () => ({}))

    const [first, second] = await Promise.all([
      redeemPromoCode({ code: 'launch20', userId: 'u1' }),
      redeemPromoCode({ code: 'launch20', userId: 'u2' }),
    ])

    expect([first.ok, second.ok].filter(Boolean)).toHaveLength(1)
    expect(JSON.parse(stored).usedCount).toBe(1)
    expect(winner).toBeTruthy()
  })
})
