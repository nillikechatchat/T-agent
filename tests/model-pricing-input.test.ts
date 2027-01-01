import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { validateModelPricingInput } from '@/lib/model-pricing-input'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
const models = vi.hoisted(() => ({ invalidateModelPricingCache: vi.fn() }))

vi.mock('@/lib/session-guard', () => sessionGuard)
vi.mock('@/lib/models', () => models)

import { POST as createPricing } from '@/app/api/settings/model-pricing/route'
import { PATCH as patchPricing } from '@/app/api/settings/model-pricing/[id]/route'

const adminSession = { ok: true, userId: 'admin-1', role: 'admin' }

function request(path: string, body: unknown, method = 'POST') {
  return new NextRequest(`http://localhost${path}`, {
    method,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

describe('model pricing input validation', () => {
  it('accepts valid pricing', () => {
    const result = validateModelPricingInput({
      modelKey: 'gpt-example', displayName: 'Example', inputPrice: 0.01, outputPrice: 0.03,
    })
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.value.currency).toBe('CNY')
  })

  it.each([
    [{ modelKey: '', inputPrice: 0, outputPrice: 0 }, 'modelKey 必填且不超过 200 字符'],
    [{ modelKey: 'm', inputPrice: '0.01', outputPrice: 0 }, 'inputPrice 必须是 0 到 100000000 之间的数字'],
    [{ modelKey: 'm', inputPrice: -1, outputPrice: 0 }, 'inputPrice 必须是 0 到 100000000 之间的数字'],
    [{ modelKey: 'm', inputPrice: 0, outputPrice: Number.POSITIVE_INFINITY }, 'outputPrice 必须是 0 到 100000000 之间的数字'],
    [{ modelKey: 'm', inputPrice: 0, outputPrice: 0, currency: 'cny' }, 'currency 必须是三位大写币种代码'],
    [{ modelKey: 'm', inputPrice: 0, outputPrice: 0, userId: 'u1' }, '不支持的字段: userId'],
  ])('rejects invalid pricing %#', (payload, expected) => {
    const result = validateModelPricingInput(payload)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toBe(expected)
  })
})

describe('model pricing routes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionGuard.requireSession.mockResolvedValue(adminSession)
  })

  it('rejects non-numeric prices instead of silently coercing to zero', async () => {
    const res = await createPricing(request('/api/settings/model-pricing', {
      modelKey: 'm', inputPrice: 'free', outputPrice: 0,
    }))
    expect(res.status).toBe(400)
    expect(db.modelPricing.create).not.toHaveBeenCalled()
  })

  it('rejects malformed JSON on PATCH', async () => {
    vi.mocked(db.modelPricing.findUnique).mockResolvedValue({ id: 'p1', modelKey: 'm' } as never)
    const res = await patchPricing(request('/api/settings/model-pricing/p1', '{oops', 'PATCH'), {
      params: Promise.resolve({ id: 'p1' }),
    })
    expect(res.status).toBe(400)
    expect(db.modelPricing.update).not.toHaveBeenCalled()
  })
})
