import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '@/lib/db'
import { addProvider, checkProviderHealth, updateProvider } from '@/lib/protocol-stack/provider-registry'
import { getRouteConfig } from '@/lib/protocol-stack/route-engine'
import { decryptApiKey, encryptApiKey, isEncrypted } from '@/lib/crypto'

describe('provider credential storage', () => {
  beforeEach(() => vi.clearAllMocks())

  it('encrypts new and rotated API keys at rest', async () => {
    vi.mocked(db.modelProvider.create).mockImplementation((async ({ data }: { data: unknown }) => data) as never)
    vi.mocked(db.modelProvider.update).mockImplementation((async ({ data }: { data: unknown }) => data) as never)

    const created = await addProvider({
      name: 'provider', type: 'custom', baseUrl: 'https://example.com/v1',
      apiKey: 'sk-secret', models: [],
    })
    expect(isEncrypted(created.apiKeyEnc)).toBe(true)
    expect(decryptApiKey(created.apiKeyEnc)).toBe('sk-secret')

    await updateProvider('provider-1', { apiKey: 'sk-rotated' })
    expect(db.modelProvider.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ apiKeyEnc: expect.not.stringContaining('sk-rotated') }),
    }))
  })

  it('decrypts credentials for health checks and legacy route resolution', async () => {
    const encrypted = encryptApiKey('sk-secret')
    vi.mocked(db.modelProvider.findFirst).mockResolvedValue({
      id: 'provider-1', name: 'p', type: 'custom', baseUrl: 'https://example.com/v1',
      apiKeyEnc: encrypted, status: 'active',
    } as never)
    vi.mocked(db.modelRoute.findFirst).mockResolvedValue({
      providerId: 'provider-1', modelName: 'model-1', maxTokens: 1000, temperature: 0.2,
    } as never)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200 }))

    await checkProviderHealth('provider-1')
    expect(fetch).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
      headers: { Authorization: 'Bearer sk-secret' },
    }))
    await expect(getRouteConfig()).resolves.toMatchObject({ apiKey: 'sk-secret' })
    vi.unstubAllGlobals()
  })

  it('rejects cloud metadata baseUrl on create and update', async () => {
    await expect(addProvider({
      name: 'internal', type: 'custom', baseUrl: 'http://169.254.169.254/latest', apiKey: '', models: [],
    })).rejects.toThrow('baseUrl 不安全')
    await expect(updateProvider('provider-1', { baseUrl: 'http://100.100.100.200/latest' }))
      .rejects.toThrow('baseUrl 不安全')
    expect(db.modelProvider.create).not.toHaveBeenCalled()
    expect(db.modelProvider.update).not.toHaveBeenCalled()
  })

  it('allows local model endpoints such as ollama', async () => {
    vi.mocked(db.modelProvider.update).mockImplementation((async ({ data }: { data: unknown }) => data) as never)
    await expect(updateProvider('provider-1', { baseUrl: 'http://127.0.0.1:11434/v1' })).resolves.toBeTruthy()
  })

  it('does not fetch for metadata stored baseUrl during health check', async () => {
    vi.mocked(db.modelProvider.findFirst).mockResolvedValue({
      id: 'provider-1', name: 'p', type: 'custom', baseUrl: 'http://169.254.169.254/latest',
      apiKeyEnc: '', status: 'active',
    } as never)
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const result = await checkProviderHealth('provider-1')
    expect(result.ok).toBe(false)
    expect(fetchSpy).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
})
