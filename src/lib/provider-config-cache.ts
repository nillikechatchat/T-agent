import { decryptApiKey } from '@/lib/crypto'

const CACHE_TTL_MS = 10_000

type CipherProvider = {
  id: string
  apiKey: string
}

type CacheEntry = {
  plaintext: string
  ciphertext: string
  expiresAt: number
}

const globalForProviderKeys = globalThis as unknown as {
  __tagentProviderKeyCache?: Map<string, CacheEntry>
}

const keyCache = globalForProviderKeys.__tagentProviderKeyCache ?? new Map<string, CacheEntry>()
globalForProviderKeys.__tagentProviderKeyCache = keyCache

export function getDecryptedProviderApiKey(provider: CipherProvider): string {
  if (!provider.apiKey) return ''
  const cached = keyCache.get(provider.id)
  const now = Date.now()
  if (cached && cached.ciphertext === provider.apiKey && cached.expiresAt > now) {
    return cached.plaintext
  }

  const plaintext = decryptApiKey(provider.apiKey)
  keyCache.set(provider.id, {
    plaintext,
    ciphertext: provider.apiKey,
    expiresAt: now + CACHE_TTL_MS,
  })
  while (keyCache.size > 200) {
    const oldestKey = keyCache.keys().next().value
    if (!oldestKey) break
    keyCache.delete(oldestKey)
  }
  return plaintext
}

export function invalidateProviderApiKeyCache(providerId?: string): void {
  if (providerId) keyCache.delete(providerId)
  else keyCache.clear()
}

export function resetProviderApiKeyCacheForTests(): void {
  keyCache.clear()
}
