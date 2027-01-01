import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  isProviderConfigured: vi.fn(),
  findUnique: vi.fn(),
  conversationFindFirst: vi.fn(),
  agentFindFirst: vi.fn(),
  upsert: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({
  requireSession: mocks.requireSession,
}))

vi.mock('@/lib/llm', () => ({
  isProviderConfigured: mocks.isProviderConfigured,
}))

vi.mock('@/lib/db', () => ({
  db: {
    userPreference: {
      findUnique: mocks.findUnique,
      upsert: mocks.upsert,
    },
    conversation: { findFirst: mocks.conversationFindFirst },
    agent: { findFirst: mocks.agentFindFirst },
  },
}))

import { GET, POST } from '@/app/api/onboarding/activation/route'

const session = { ok: true, userId: 'u1', role: 'user', username: 'alice' }
const request = (body?: unknown) =>
  new NextRequest('http://localhost/api/onboarding/activation', {
    method: body ? 'POST' : 'GET',
    body: body ? JSON.stringify(body) : undefined,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
  })

describe('/api/onboarding/activation', () => {
  beforeEach(() => {
    mocks.requireSession.mockReset().mockResolvedValue(session)
    mocks.isProviderConfigured.mockReset().mockResolvedValue(false)
    mocks.findUnique.mockReset().mockResolvedValue(null)
    mocks.conversationFindFirst.mockReset().mockResolvedValue(null)
    mocks.agentFindFirst.mockReset().mockResolvedValue(null)
    mocks.upsert.mockReset().mockResolvedValue(null)
  })

  it('新用户返回未完成的三步状态', async () => {
    const res = await GET(request())
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.activation).toMatchObject({
      completed: false,
      dismissed: false,
      steps: { conversation: false, personal: false, provider: false },
    })
  })

  it('按真实数据识别已完成步骤', async () => {
    mocks.conversationFindFirst.mockResolvedValue({ id: 'conv-1' })
    mocks.agentFindFirst.mockResolvedValue({ id: 'agent-1' })
    mocks.isProviderConfigured.mockResolvedValue(true)
    const res = await GET(request())
    const body = await res.json()
    expect(body.activation.steps).toEqual({
      conversation: true,
      personal: true,
      provider: true,
    })
  })

  it('dismiss 仅隐藏引导不标记完成', async () => {
    mocks.findUnique.mockResolvedValue({ value: 'dismissed' })
    const res = await POST(request({ action: 'dismiss' }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.activation.dismissed).toBe(true)
    expect(body.activation.completed).toBe(false)
    expect(mocks.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ value: 'dismissed' }),
    }))
  })

  it('三步全部完成后标记 completed', async () => {
    mocks.conversationFindFirst.mockResolvedValue({ id: 'conv-1' })
    mocks.agentFindFirst.mockResolvedValue({ id: 'agent-1' })
    mocks.isProviderConfigured.mockResolvedValue(true)
    const res = await POST(request({ step: 'provider' }))
    const body = await res.json()
    expect(body.activation.completed).toBe(true)
  })

  it('拒绝非法 step', async () => {
    const res = await POST(request({ step: 'unknown' }))
    expect(res.status).toBe(400)
    expect(mocks.upsert).not.toHaveBeenCalled()
  })
})
