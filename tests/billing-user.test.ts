import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  isPaymentsEnabled: vi.fn(),
  getStripeClient: vi.fn(),
  applySubscriptionStatus: vi.fn(),
  recordStripePayment: vi.fn(),
  userFindUnique: vi.fn(),
}))

vi.mock('@/lib/payments', () => ({
  isPaymentsEnabled: mocks.isPaymentsEnabled,
  getStripeClient: mocks.getStripeClient,
  applySubscriptionStatus: mocks.applySubscriptionStatus,
  recordStripePayment: mocks.recordStripePayment,
  clearBillingAlerts: vi.fn(async () => {}),
  findSubscriptionByStripeReference: vi.fn(async () => null),
  recordStripePaymentFailure: vi.fn(async () => {}),
  getSubscription: vi.fn(async () => null),
}))
vi.mock('@/lib/db', () => ({ db: { user: { findUnique: mocks.userFindUnique } } }))
vi.mock('@/lib/funnel-events', () => ({ recordFunnelEvent: vi.fn(async () => {}) }))
vi.mock('@/lib/billing', () => ({ getBillingPlans: () => [] }))

import { POST } from '@/app/api/payments/stripe/webhook/route'
import { normalizeBillingUserId } from '@/lib/billing-user'

describe('billing user existence guard', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.isPaymentsEnabled.mockReturnValue(true)
    mocks.userFindUnique.mockResolvedValue(null)
    mocks.getStripeClient.mockResolvedValue({
      webhooks: {
        constructEvent: () => ({
          type: 'checkout.session.completed',
          data: {
            object: {
              id: 'cs_1',
              metadata: { userId: 'ghost-user', planId: 'pro' },
              client_reference_id: 'ghost-user',
              subscription: 'sub_1',
              amount_total: 9900,
            },
          },
        }),
      },
    })
  })

  it('normalizes and rejects invalid user ids', () => {
    expect(normalizeBillingUserId('  u1  ')).toBe('u1')
    expect(normalizeBillingUserId({ nested: 'x' })).toBeNull()
    expect(normalizeBillingUserId('x'.repeat(129))).toBeNull()
  })

  it('does not activate subscriptions for non-existent users', async () => {
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test'
    const req = new NextRequest('http://localhost/api/payments/stripe/webhook', {
      method: 'POST',
      headers: { 'stripe-signature': 'sig' },
      body: '{}',
    })
    const res = await POST(req)
    expect(res.status).toBe(200)
    expect(mocks.applySubscriptionStatus).not.toHaveBeenCalled()
    expect(mocks.recordStripePayment).not.toHaveBeenCalled()
  })
})
