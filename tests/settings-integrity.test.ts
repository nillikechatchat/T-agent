import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  settingFindMany: vi.fn(),
  settingCreateMany: vi.fn(),
  customProviderFindMany: vi.fn(),
  modelPricingFindMany: vi.fn(),
  modelPricingCreate: vi.fn(),
  requireSession: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    setting: {
      findMany: mocks.settingFindMany,
      createMany: mocks.settingCreateMany,
    },
    customProvider: { findMany: mocks.customProviderFindMany },
    modelPricing: {
      findMany: mocks.modelPricingFindMany,
      create: mocks.modelPricingCreate,
    },
  },
}))

vi.mock('@/lib/session-guard', () => ({
  requireSession: mocks.requireSession,
}))

import { getNotificationPreferences } from '@/lib/notifications'
import { clampFeedLimit, getFeedSettings } from '@/lib/feed-settings'
import { POST as initializePricing } from '@/app/api/settings/model-pricing/initialize/route'
import { GET as getSettings, PUT as putSettings } from '@/app/api/settings/route'
import { NextRequest } from 'next/server'

describe('设置项只保留后端真正读取的配置', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.settingFindMany.mockResolvedValue([])
    mocks.settingCreateMany.mockResolvedValue({ count: 0 })
    mocks.customProviderFindMany.mockResolvedValue([])
    mocks.modelPricingFindMany.mockResolvedValue([])
    mocks.modelPricingCreate.mockResolvedValue({})
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'admin-1', role: 'admin' })
  })

  it('通知偏好未配置时回退默认值', async () => {
    await expect(getNotificationPreferences()).resolves.toEqual({ taskDone: true, error: true })
  })

  it('通知偏好读取 notify.* 并把非 true 视为关闭', async () => {
    mocks.settingFindMany.mockResolvedValue([
      { key: 'notify.taskDone', value: 'false' },
      { key: 'notify.error', value: 'true' },
    ])
    await expect(getNotificationPreferences()).resolves.toEqual({ taskDone: false, error: true })
  })

  it('数据库异常时通知偏好回退默认值而非抛出', async () => {
    mocks.settingFindMany.mockRejectedValue(new Error('db down'))
    await expect(getNotificationPreferences()).resolves.toEqual({ taskDone: true, error: true })
  })

  it('资讯条数夹紧到 [1, 100] 并回退非法值', () => {
    expect(clampFeedLimit('20')).toBe(20)
    expect(clampFeedLimit('0')).toBe(1)
    expect(clampFeedLimit('999')).toBe(100)
    expect(clampFeedLimit('abc')).toBe(30)
    expect(clampFeedLimit(undefined)).toBe(30)
  })

  it('资讯设置读取 data.maxResults', async () => {
    mocks.settingFindMany.mockResolvedValue([{ key: 'data.maxResults', value: '45' }])
    await expect(getFeedSettings()).resolves.toMatchObject({ maxResults: 45 })
  })

  it('初始化价格只写入有价格且尚未存在的模型', async () => {
    mocks.customProviderFindMany.mockResolvedValue([
      {
        id: 'prov-1',
        name: 'DeepSeek',
        models: JSON.stringify([
          { id: 'deepseek-chat', name: 'V3', inputPrice: 2, outputPrice: 8 },
          { id: 'no-price', name: '无价' },
        ]),
      },
    ])
    mocks.modelPricingFindMany.mockResolvedValue([])

    const response = await initializePricing(
      new NextRequest('http://localhost/api/settings/model-pricing/initialize', { method: 'POST' })
    )
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body).toMatchObject({ ok: true, initialized: 1, skipped: 1 })
    expect(mocks.modelPricingCreate).toHaveBeenCalledTimes(1)
    expect(mocks.modelPricingCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        modelKey: 'custom:prov-1:deepseek-chat',
        inputPrice: 2,
        outputPrice: 8,
        currency: 'CNY',
      }),
    })
  })

  it('初始化价格不覆盖已存在的记录', async () => {
    mocks.customProviderFindMany.mockResolvedValue([
      {
        id: 'prov-1',
        name: 'DeepSeek',
        models: JSON.stringify([{ id: 'deepseek-chat', name: 'V3', inputPrice: 2, outputPrice: 8 }]),
      },
    ])
    mocks.modelPricingFindMany.mockResolvedValue([{ modelKey: 'custom:prov-1:deepseek-chat' }])

    const response = await initializePricing(
      new NextRequest('http://localhost/api/settings/model-pricing/initialize', { method: 'POST' })
    )
    const body = await response.json()

    expect(body).toMatchObject({ initialized: 0, skipped: 1 })
    expect(mocks.modelPricingCreate).not.toHaveBeenCalled()
  })

  it('非管理员不能初始化价格', async () => {
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'user-1', role: 'user' })
    const response = await initializePricing(
      new NextRequest('http://localhost/api/settings/model-pricing/initialize', { method: 'POST' })
    )
    expect(response.status).toBe(403)
    expect(mocks.modelPricingCreate).not.toHaveBeenCalled()
  })

  it('设置接口不再下发已废弃的失效配置', async () => {
    mocks.settingFindMany.mockResolvedValue([
      { key: 'general.theme', value: 'dark', category: 'general', secret: false },
      { key: 'general.language', value: 'zh-CN', category: 'general', secret: false },
      { key: 'notify.digest', value: 'false', category: 'notify', secret: false },
    ])

    const response = await getSettings(new NextRequest('http://localhost/api/settings'))
    const body = await response.json()

    expect(Object.keys(body.settings)).toEqual(['general.theme'])
  })

  it('写入未知配置项时显式报错而非静默忽略', async () => {
    mocks.settingFindMany.mockResolvedValue([])

    const response = await putSettings(
      new NextRequest('http://localhost/api/settings', {
        method: 'PUT',
        body: JSON.stringify({ settings: { 'general.language': 'en-US' } }),
      })
    )
    const body = await response.json()

    expect(response.status).toBe(400)
    expect(body.unknownKeys).toEqual(['general.language'])
  })
})
