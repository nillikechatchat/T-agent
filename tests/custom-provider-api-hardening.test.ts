import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  findMany: vi.fn(),
  create: vi.fn(),
  findUnique: vi.fn(),
  isModelProviderUrlSafe: vi.fn(),
  loggerError: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/db', () => ({
  db: {
    customProvider: {
      findMany: mocks.findMany,
      create: mocks.create,
      findUnique: mocks.findUnique,
    },
  },
}))
vi.mock('@/lib/crypto', () => ({
  isModelProviderUrlSafe: mocks.isModelProviderUrlSafe,
  encryptApiKey: (key: string) => `enc:${key}`,
  decryptApiKey: (key: string) => key,
}))
vi.mock('@/lib/models', () => ({ invalidateModelPricingCache: vi.fn() }))
vi.mock('@/lib/api-response-metrics', () => ({ withApiMetrics: (_req: unknown, res: unknown) => res }))
vi.mock('@/lib/logger', () => ({ logger: { error: mocks.loggerError } }))

import { POST as createProvider } from '@/app/api/providers/custom/route'
import { PATCH as updateProvider } from '@/app/api/providers/custom/[id]/route'

const context = { params: Promise.resolve({ id: 'p1' }) }
const jsonRequest = (url: string, method: string, body: unknown) =>
  new NextRequest(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })

describe('custom provider API hardening', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    mocks.isModelProviderUrlSafe.mockReturnValue(true)
    mocks.findUnique.mockResolvedValue({ id: 'p1', createdBy: 'u1', models: '[]', apiKey: '' })
  })

  it('blocks non-admin provider creation', async () => {
    const res = await createProvider(jsonRequest('http://localhost/api/providers/custom', 'POST', {
      name: 'Local',
      baseUrl: 'http://127.0.0.1:11434/v1',
    }))
    expect(res.status).toBe(403)
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it('validates provider creation fields before persisting', async () => {
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'admin-1', role: 'admin' })
    expect((await createProvider(jsonRequest('http://localhost/api/providers/custom', 'POST', {
      name: 'Local',
      baseUrl: 'http://127.0.0.1:11434/v1',
      isBuiltin: true,
    }))).status).toBe(400)
    expect((await createProvider(jsonRequest('http://localhost/api/providers/custom', 'POST', {
      name: 'x'.repeat(121),
      baseUrl: 'http://127.0.0.1:11434/v1',
    }))).status).toBe(400)
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it('validates PATCH payload types and caps model list size', async () => {
    expect((await updateProvider(jsonRequest('http://localhost/api/providers/custom/p1', 'PATCH', {
      enabled: 'yes',
    }), context)).status).toBe(400)
    expect((await updateProvider(jsonRequest('http://localhost/api/providers/custom/p1', 'PATCH', {
      models: Array(201).fill({ id: 'm1' }),
    }), context)).status).toBe(400)
  })
})
