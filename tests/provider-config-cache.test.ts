import { beforeEach, describe, expect, it, vi } from 'vitest'
import { encryptApiKey } from '@/lib/crypto'
import {
  getDecryptedProviderApiKey,
  invalidateProviderApiKeyCache,
  resetProviderApiKeyCacheForTests,
} from '@/lib/provider-config-cache'
import {
  getModelPricing,
  invalidateModelPricingCache,
  resetModelPricingCacheForTests,
} from '@/lib/models'

const mocks = vi.hoisted(() => ({
  pricingFindUnique: vi.fn(),
  providerFindUnique: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    modelPricing: { findUnique: mocks.pricingFindUnique },
    customProvider: { findUnique: mocks.providerFindUnique },
  },
}))

describe('provider configuration caches', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetProviderApiKeyCacheForTests()
    resetModelPricingCacheForTests()
  })

  it('reuses decrypted keys only for the same ciphertext', () => {
    const firstCiphertext = encryptApiKey('sk-first')
    const secondCiphertext = encryptApiKey('sk-second')
    expect(getDecryptedProviderApiKey({ id: 'p1', apiKey: firstCiphertext })).toBe('sk-first')
    expect(getDecryptedProviderApiKey({ id: 'p1', apiKey: firstCiphertext })).toBe('sk-first')
    expect(getDecryptedProviderApiKey({ id: 'p1', apiKey: secondCiphertext })).toBe('sk-second')

    invalidateProviderApiKeyCache('p1')
    expect(getDecryptedProviderApiKey({ id: 'p1', apiKey: secondCiphertext })).toBe('sk-second')
  })

  it('caches pricing lookups and invalidates changed model prices', async () => {
    mocks.pricingFindUnique.mockResolvedValue({
      modelKey: 'model-a', enabled: true, inputPrice: 2, outputPrice: 8, currency: 'CNY',
    })
    await expect(getModelPricing('model-a')).resolves.toMatchObject({ input: 2, output: 8 })
    await getModelPricing('model-a')
    expect(mocks.pricingFindUnique).toHaveBeenCalledTimes(1)

    mocks.pricingFindUnique.mockResolvedValue({
      modelKey: 'model-a', enabled: true, inputPrice: 3, outputPrice: 10, currency: 'CNY',
    })
    invalidateModelPricingCache('model-a')
    await expect(getModelPricing('model-a')).resolves.toMatchObject({ input: 3, output: 10 })
    expect(mocks.pricingFindUnique).toHaveBeenCalledTimes(2)
  })

  it('coalesces concurrent pricing misses', async () => {
    let resolveLookup: ((value: unknown) => void) | undefined
    mocks.pricingFindUnique.mockReturnValue(new Promise((resolve) => {
      resolveLookup = resolve
    }))

    const first = getModelPricing('model-concurrent')
    const second = getModelPricing('model-concurrent')
    resolveLookup?.({
      modelKey: 'model-concurrent', enabled: true, inputPrice: 1, outputPrice: 2, currency: 'CNY',
    })

    await expect(Promise.all([first, second])).resolves.toMatchObject([
      { input: 1, output: 2 },
      { input: 1, output: 2 },
    ])
    expect(mocks.pricingFindUnique).toHaveBeenCalledTimes(1)
  })

  it('does not cache transient lookup failures', async () => {
    mocks.pricingFindUnique.mockRejectedValueOnce(new Error('database unavailable'))
    await expect(getModelPricing('model-retry')).resolves.toBeNull()

    mocks.pricingFindUnique.mockResolvedValueOnce({
      modelKey: 'model-retry', enabled: true, inputPrice: 1, outputPrice: 2, currency: 'CNY',
    })
    await expect(getModelPricing('model-retry')).resolves.toMatchObject({ input: 1, output: 2 })
    expect(mocks.pricingFindUnique).toHaveBeenCalledTimes(2)
  })
})
