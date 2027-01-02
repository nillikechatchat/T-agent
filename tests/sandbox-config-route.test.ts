import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  agentFindUnique: vi.fn(),
  sandboxUpsert: vi.fn(),
  sandboxFindUnique: vi.fn(),
  encryptApiKey: vi.fn((value: string) => `enc:${value}`),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/crypto', () => ({ encryptApiKey: mocks.encryptApiKey }))
vi.mock('@/lib/db', () => ({
  db: {
    agent: { findUnique: mocks.agentFindUnique },
    sandboxConfig: { upsert: mocks.sandboxUpsert, findUnique: mocks.sandboxFindUnique },
  },
}))

import { PUT } from '@/app/api/sandbox/config/route'

const request = (body: unknown, agentId = 'agent-1') => new NextRequest(
  `http://localhost/api/sandbox/config?agentId=${agentId}`,
  { method: 'PUT', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } },
)

const ownerAgent = { createdBy: 'u1' }

describe('PUT /api/sandbox/config validation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    mocks.agentFindUnique.mockResolvedValue(ownerAgent)
    mocks.sandboxUpsert.mockResolvedValue({
      agentId: 'agent-1',
      provider: 'auto',
      firecrackerKernelPath: null,
      firecrackerRootfsPath: null,
      firecrackerVmUser: 'root',
      maxTimeout: 300000,
      allowNetwork: false,
    })
  })

  it('rejects invalid provider, timeout and non-string fields', async () => {
    expect((await PUT(request({ provider: 'qemu' }))).status).toBe(400)
    expect((await PUT(request({ maxTimeout: 100 }))).status).toBe(400)
    expect((await PUT(request({ firecrackerKernelPath: 123 }))).status).toBe(400)
    expect((await PUT(request({ firecrackerKernelPath: 'x'.repeat(501) }))).status).toBe(400)
    expect((await PUT(request({ firecrackerVmPassword: 'x'.repeat(257) }))).status).toBe(400)
    expect(mocks.sandboxUpsert).not.toHaveBeenCalled()
  })

  it('blocks non-admin sandbox network access', async () => {
    expect((await PUT(request({ allowNetwork: true }))).status).toBe(403)
    expect(mocks.sandboxUpsert).not.toHaveBeenCalled()
  })

  it('allows admins to enable network and stores sanitized fields', async () => {
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'admin-1', role: 'admin' })
    mocks.agentFindUnique.mockResolvedValue({ createdBy: '' })
    const res = await PUT(request({
      provider: 'docker',
      maxTimeout: 60000,
      allowNetwork: true,
      firecrackerVmPassword: 'secret',
    }))
    expect(res.status).toBe(200)
    expect(mocks.sandboxUpsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({
        provider: 'docker',
        maxTimeout: 60000,
        allowNetwork: true,
        firecrackerVmPassword: 'enc:secret',
      }),
    }))
  })
})
