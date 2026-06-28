import { describe, it, expect } from 'vitest'
import { getProviderByModel, parseCustomModel, type Provider } from '@/lib/llm'

describe('getProviderByModel 自定义服务商路由', () => {
  it('custom:xxx:yyy 应路由到 custom', () => {
    expect(getProviderByModel('custom:xxx:yyy')).toBe<Provider>('custom')
  })

  it('所有模型 ID 统一路由到 custom', () => {
    expect(getProviderByModel('glm-4.6')).toBe<Provider>('custom')
    expect(getProviderByModel('deepseek-chat')).toBe<Provider>('custom')
    expect(getProviderByModel('gpt-4')).toBe<Provider>('custom')
    expect(getProviderByModel('claude-3-opus')).toBe<Provider>('custom')
  })

  it('应不区分大小写', () => {
    expect(getProviderByModel('GLM-4.6')).toBe<Provider>('custom')
    expect(getProviderByModel('CUSTOM:a:b')).toBe<Provider>('custom')
  })
})

describe('getProviderByModel 默认值', () => {
  it('未知模型应返回 custom', () => {
    expect(getProviderByModel('unknown-model-xyz')).toBe<Provider>('custom')
  })

  it('空字符串应返回 custom', () => {
    expect(getProviderByModel('')).toBe<Provider>('custom')
  })
})

describe('parseCustomModel 自定义模型 ID 解析', () => {
  it('标准格式 custom:{providerId}:{modelId} 应正确解析', () => {
    const result = parseCustomModel('custom:abc123:gpt-4')
    expect(result).toEqual({ providerId: 'abc123', modelId: 'gpt-4' })
  })

  it('modelId 含冒号时只 split 前两段', () => {
    const result = parseCustomModel('custom:provider1:gpt-4:latest')
    expect(result).toEqual({ providerId: 'provider1', modelId: 'gpt-4:latest' })
  })

  it('非 custom: 前缀应返回 null', () => {
    expect(parseCustomModel('glm-4.6')).toBeNull()
    expect(parseCustomModel('gpt-4')).toBeNull()
  })

  it('缺少 modelId 部分应返回 null', () => {
    expect(parseCustomModel('custom:onlyprovider')).toBeNull()
    expect(parseCustomModel('custom:onlyprovider:')).toBeNull()
  })

  it('缺少 providerId 部分应返回 null', () => {
    expect(parseCustomModel('custom::model')).toBeNull()
  })

  it('空字符串应返回 null', () => {
    expect(parseCustomModel('')).toBeNull()
  })
})
