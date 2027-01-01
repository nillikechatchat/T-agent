import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  isProviderConfigured: vi.fn(),
  findUnique: vi.fn(),
  conversationFindFirst: vi.fn(),
  agentFindFirst: vi.fn(),
  providerFindFirst: vi.fn(),
  upsert: vi.fn(),
  getBillingPlans: vi.fn(),
  getSubscription: vi.fn(),
  listTrialConversionAlerts: vi.fn(),
  resolveUpgradeHint: vi.fn(),
  checkUsageQuota: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({
  requireSession: mocks.requireSession,
}))

vi.mock('@/lib/llm', () => ({
  isProviderConfigured: mocks.isProviderConfigured,
}))

vi.mock('@/lib/billing', () => ({ getBillingPlans: mocks.getBillingPlans }))
vi.mock('@/lib/payments', () => ({
  getSubscription: mocks.getSubscription,
  listTrialConversionAlerts: mocks.listTrialConversionAlerts,
}))
vi.mock('@/lib/upgrade-hints', () => ({ resolveUpgradeHint: mocks.resolveUpgradeHint }))
vi.mock('@/lib/usage-quota', () => ({ checkUsageQuota: mocks.checkUsageQuota }))

vi.mock('@/lib/db', () => ({
  db: {
    userPreference: {
      findUnique: mocks.findUnique,
      upsert: mocks.upsert,
    },
    conversation: { findFirst: mocks.conversationFindFirst },
    agent: { findFirst: mocks.agentFindFirst },
    customProvider: { findFirst: mocks.providerFindFirst },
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
    mocks.providerFindFirst.mockReset().mockResolvedValue(null)
    mocks.upsert.mockReset().mockResolvedValue(null)
    mocks.getBillingPlans.mockReset().mockReturnValue([])
    mocks.getSubscription.mockReset().mockResolvedValue(null)
    mocks.listTrialConversionAlerts.mockReset().mockResolvedValue([])
    mocks.resolveUpgradeHint.mockReset().mockReturnValue(null)
    mocks.checkUsageQuota.mockReset().mockResolvedValue(null)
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

  it('restore 恢复引导并清空 dismissed 状态', async () => {
    mocks.findUnique.mockResolvedValue(null)
    const res = await POST(request({ action: 'restore' }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.activation.dismissed).toBe(false)
    expect(body.activation.completed).toBe(false)
    expect(mocks.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ value: 'active' }),
      update: expect.objectContaining({ value: 'active' }),
    }))
  })

  it('返回已启用的模型服务商名称用于引导文案', async () => {
    mocks.providerFindFirst.mockResolvedValue({ name: 'DeepSeek' })
    const res = await GET(request())
    const body = await res.json()
    expect(body.activation.modelProviderName).toBe('DeepSeek')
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

  it('accumulates unique completed steps without overwriting previous ones', async () => {
    mocks.findUnique.mockImplementation(async ({ where }: { where: { userId_key?: { key: string } } }) => {
      if (where.userId_key?.key === 'onboarding.activationSteps') {
        return { value: JSON.stringify(['conversation', 'invalid-step']) }
      }
      return null
    })
    const res = await POST(request({ step: 'personal' }))
    expect(res.status).toBe(200)
    expect(mocks.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({
        key: 'onboarding.activationSteps',
        value: JSON.stringify(['conversation', 'personal']),
      }),
      update: { value: JSON.stringify(['conversation', 'personal']) },
    }))

    mocks.findUnique.mockImplementation(async ({ where }: { where: { userId_key?: { key: string } } }) => {
      if (where.userId_key?.key === 'onboarding.activationSteps') {
        return { value: JSON.stringify(['conversation', 'personal']) }
      }
      return null
    })
    mocks.upsert.mockClear()
    await POST(request({ step: 'personal' }))
    expect(mocks.upsert).not.toHaveBeenCalled()
  })

  it('已订阅付费套餐时模型接入步骤视为完成', async () => {
    mocks.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ value: 'pro' })
    mocks.getBillingPlans.mockReturnValue([
      { id: 'free', name: '免费版', dailyTokenLimit: 0, dailyCostLimit: 0, monthlyTokenLimit: 0, priceCny: 0 },
      { id: 'pro', name: '专业版', dailyTokenLimit: 0, dailyCostLimit: 0, monthlyTokenLimit: 0, priceCny: 99 },
    ])
    const res = await GET(request())
    const body = await res.json()
    expect(body.activation.steps.provider).toBe(true)
  })

  it('存在升级建议时模型接入步骤视为完成', async () => {
    mocks.resolveUpgradeHint.mockReturnValue({
      id: 'free-plan', tone: 'info', title: 't', desc: 'd',
      planId: 'pro', planName: '专业版', priceCny: 99, cta: '查看套餐',
    })
    const res = await GET(request())
    const body = await res.json()
    expect(body.activation.steps.provider).toBe(true)
  })

  it('已有模型调用用量时模型接入步骤视为完成', async () => {
    mocks.checkUsageQuota.mockResolvedValue({
      ok: true,
      status: {
        tokensUsed: 1200,
        costUsed: 0.02,
        monthlyTokensUsed: 1200,
      },
    })
    const res = await GET(request())
    const body = await res.json()
    expect(mocks.checkUsageQuota).toHaveBeenCalledWith('u1', 'user')
    expect(body.activation.steps.provider).toBe(true)
  })

  it('仅有用量查询但没有消耗时不算完成模型接入', async () => {
    mocks.checkUsageQuota.mockResolvedValue({
      ok: true,
      status: { tokensUsed: 0, costUsed: 0, monthlyTokensUsed: 0 },
    })
    const res = await GET(request())
    const body = await res.json()
    expect(body.activation.steps.provider).toBe(false)
  })
})
