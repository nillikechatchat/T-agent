import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  settingFindMany: vi.fn(),
  settingFindUnique: vi.fn(),
  settingCreate: vi.fn(),
  settingUpdate: vi.fn(),
  settingDelete: vi.fn(),
  userFindUnique: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    setting: {
      findMany: mocks.settingFindMany,
      findUnique: mocks.settingFindUnique,
      create: mocks.settingCreate,
      update: mocks.settingUpdate,
      delete: mocks.settingDelete,
    },
    user: { findUnique: mocks.userFindUnique },
  },
}))

import {
  apiTokenSettingKey,
  createApiToken,
  hashApiToken,
  isApiTokenExpired,
  listApiTokens,
  normalizeApiTokenScopes,
  revokeApiToken,
  verifyApiToken,
} from '@/lib/api-tokens'

const NOW = new Date('2027-03-01T00:00:00.000Z')

function storedRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: 'tok-1',
    userId: 'user-1',
    name: '同步脚本',
    prefix: 'tagt_abcdef',
    scopes: ['read', 'write'],
    createdAt: NOW.toISOString(),
    lastUsedAt: null,
    expiresAt: null,
    ...overrides,
  }
}

describe('api tokens', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.settingFindMany.mockResolvedValue([])
    mocks.settingCreate.mockResolvedValue({})
    mocks.settingUpdate.mockResolvedValue({})
    mocks.settingDelete.mockResolvedValue({})
    mocks.userFindUnique.mockResolvedValue({
      id: 'user-1',
      username: 'alice',
      role: 'user',
      status: 'active',
    })
  })

  it('normalizes scopes', () => {
    expect(normalizeApiTokenScopes(undefined)).toEqual(['read', 'write'])
    expect(normalizeApiTokenScopes(['write'])).toEqual(['read', 'write'])
    expect(normalizeApiTokenScopes(['read'])).toEqual(['read'])
    expect(normalizeApiTokenScopes(['unknown'])).toEqual(['read'])
    expect(normalizeApiTokenScopes([])).toEqual(['read'])
  })

  it('creates a token, stores only its hash and returns the plaintext once', async () => {
    const result = await createApiToken('user-1', { name: '同步脚本', expiresInDays: 30 }, NOW)
    expect(result.ok).toBe(true)
    if (!result.ok) return

    expect(result.token.startsWith('tagt_')).toBe(true)
    expect(result.tokenView).toMatchObject({
      name: '同步脚本',
      scopes: ['read', 'write'],
      lastUsedAt: null,
      expired: false,
    })
    expect(result.tokenView.expiresAt).toBe('2027-03-31T00:00:00.000Z')

    const createArg = mocks.settingCreate.mock.calls[0][0].data
    expect(createArg.key).toBe(apiTokenSettingKey(result.token))
    expect(createArg.key).toBe(`api-token:${hashApiToken(result.token)}`)
    expect(createArg.category).toBe('api-token')
    expect(createArg.value).not.toContain(result.token)
    expect(JSON.parse(createArg.value)).toMatchObject({
      userId: 'user-1',
      scopes: ['read', 'write'],
    })
  })

  it('rejects invalid expiry and enforces the per-user cap', async () => {
    await expect(createApiToken('user-1', { expiresInDays: 0 }, NOW)).resolves.toEqual({
      ok: false,
      reason: expect.stringContaining('有效期'),
    })
    await expect(createApiToken('user-1', { expiresInDays: 999 }, NOW)).resolves.toEqual({
      ok: false,
      reason: expect.stringContaining('有效期'),
    })

    mocks.settingFindMany.mockResolvedValue(
      Array.from({ length: 10 }, (_, index) => ({
        key: `api-token:hash-${index}`,
        value: JSON.stringify(storedRecord({ id: `tok-${index}` })),
      }))
    )
    await expect(createApiToken('user-1', { name: 'x' }, NOW)).resolves.toEqual({
      ok: false,
      reason: expect.stringContaining('最多创建 10 个'),
    })
  })

  it('lists only the current user tokens without hashes', async () => {
    mocks.settingFindMany.mockResolvedValue([
      { key: 'api-token:a', value: JSON.stringify(storedRecord({ id: 'tok-1' })) },
      { key: 'api-token:b', value: JSON.stringify(storedRecord({ id: 'tok-2', userId: 'user-2' })) },
      { key: 'api-token:c', value: 'not-json' },
    ])
    const tokens = await listApiTokens('user-1', NOW)
    expect(tokens).toHaveLength(1)
    expect(tokens[0]).toMatchObject({ id: 'tok-1', prefix: 'tagt_abcdef' })
    expect(JSON.stringify(tokens)).not.toContain('hash')
  })

  it('verifies a token, checks expiry and rejects disabled users', async () => {
    const token = 'tagt_valid-token'
    const record = storedRecord({ lastUsedAt: null })
    mocks.settingFindUnique.mockResolvedValue({ value: JSON.stringify(record) })

    const verified = await verifyApiToken(token, NOW)
    expect(verified).toMatchObject({
      userId: 'user-1',
      username: 'alice',
      role: 'user',
      tokenId: 'tok-1',
      scopes: ['read', 'write'],
    })
    expect(mocks.settingFindUnique).toHaveBeenCalledWith({ where: { key: apiTokenSettingKey(token) } })
    expect(mocks.settingUpdate).toHaveBeenCalledWith({
      where: { key: apiTokenSettingKey(token) },
      data: { value: expect.stringContaining(NOW.toISOString()) },
    })

    mocks.settingUpdate.mockClear()
    mocks.settingFindUnique.mockResolvedValue({
      value: JSON.stringify(storedRecord({ lastUsedAt: NOW.toISOString() })),
    })
    await verifyApiToken(token, new Date(NOW.getTime() + 30_000))
    expect(mocks.settingUpdate).not.toHaveBeenCalled()

    mocks.settingFindUnique.mockResolvedValue({
      value: JSON.stringify(storedRecord({ expiresAt: '2027-02-01T00:00:00.000Z' })),
    })
    await expect(verifyApiToken(token, NOW)).resolves.toBeNull()

    mocks.settingFindUnique.mockResolvedValue({ value: JSON.stringify(record) })
    mocks.userFindUnique.mockResolvedValue({ id: 'user-1', username: 'alice', role: 'user', status: 'disabled' })
    await expect(verifyApiToken(token, NOW)).resolves.toBeNull()
  })

  it('rejects malformed or unknown tokens', async () => {
    await expect(verifyApiToken('not-a-token', NOW)).resolves.toBeNull()
    mocks.settingFindUnique.mockResolvedValue(null)
    await expect(verifyApiToken('tagt_missing', NOW)).resolves.toBeNull()
    expect(mocks.settingFindUnique).toHaveBeenCalledTimes(1)
  })

  it('revokes only the matching token of the current user', async () => {
    mocks.settingFindMany.mockResolvedValue([
      { key: 'api-token:a', value: JSON.stringify(storedRecord({ id: 'tok-1' })) },
      { key: 'api-token:b', value: JSON.stringify(storedRecord({ id: 'tok-2' })) },
    ])
    await expect(revokeApiToken('user-1', 'tok-2')).resolves.toBe(true)
    expect(mocks.settingDelete).toHaveBeenCalledWith({ where: { key: 'api-token:b' } })

    mocks.settingDelete.mockClear()
    await expect(revokeApiToken('user-1', 'missing')).resolves.toBe(false)
    await expect(revokeApiToken('user-2', 'tok-1')).resolves.toBe(false)
    expect(mocks.settingDelete).not.toHaveBeenCalled()
  })

  it('detects expiry boundaries', () => {
    expect(isApiTokenExpired({ expiresAt: null }, NOW)).toBe(false)
    expect(isApiTokenExpired({ expiresAt: '2027-03-02T00:00:00.000Z' }, NOW)).toBe(false)
    expect(isApiTokenExpired({ expiresAt: '2027-02-28T00:00:00.000Z' }, NOW)).toBe(true)
  })

  it('rejects non-string token names', async () => {
    const result = await createApiToken('user-1', { name: 123 as unknown as string }, NOW)
    expect(result).toEqual({ ok: false, reason: 'Token 名称必须为字符串' })
    expect(mocks.settingCreate).not.toHaveBeenCalled()
  })
})
