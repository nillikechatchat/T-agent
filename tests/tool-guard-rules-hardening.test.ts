import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  getDefaultToolGuard: vi.fn(),
  findUnique: vi.fn(),
  update: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/db', () => ({ db: { toolGuardRule: { findUnique: mocks.findUnique, update: mocks.update } } }))
vi.mock('@/lib/tool-guard', () => ({ getDefaultToolGuard: mocks.getDefaultToolGuard }))

import { GET as listRules, POST as createRule } from '@/app/api/tool-guard/rules/route'
import { PATCH as updateRule } from '@/app/api/tool-guard/rules/[id]/route'

const jsonRequest = (url: string, method: string, body?: unknown) =>
  new NextRequest(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })

describe('tool guard rules authorization and validation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    mocks.getDefaultToolGuard.mockResolvedValue({
      getRules: () => [],
      addRule: vi.fn(),
    })
    mocks.findUnique.mockResolvedValue({ id: 'r1', name: 'demo' })
    mocks.update.mockResolvedValue({ id: 'r1' })
  })

  it('restricts rule listing to admins', async () => {
    expect((await listRules(jsonRequest('http://localhost/api/tool-guard/rules', 'GET'))).status).toBe(403)
  })

  it('validates action, pattern and priority on create and update', async () => {
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'admin-1', role: 'admin' })
    expect((await createRule(jsonRequest('http://localhost/api/tool-guard/rules', 'POST', {
      name: 'r', toolName: 'bash', pattern: '[', action: 'deny',
    }))).status).toBe(400)
    expect((await createRule(jsonRequest('http://localhost/api/tool-guard/rules', 'POST', {
      name: 'r', toolName: 'bash', pattern: 'rm', action: 'block',
    }))).status).toBe(400)
    expect((await updateRule(jsonRequest('http://localhost/api/tool-guard/rules/r1', 'PATCH', {
      priority: 'high',
    }), { params: Promise.resolve({ id: 'r1' }) })).status).toBe(400)
  })
})
