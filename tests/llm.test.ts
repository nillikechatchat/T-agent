import { describe, it, expect } from 'vitest'
import { getProviderByModel, parseCustomModel, type Provider } from '@/lib/llm'

describe('getProviderByModel 厂商路由', () => {
  it('glm-4.6 应路由到 zai', () => {
    expect(getProviderByModel('glm-4.6')).toBe<Provider>('zai')
  })

  it('deepseek-chat 应路由到 deepseek', () => {
    expect(getProviderByModel('deepseek-chat')).toBe<Provider>('deepseek')
  })

  it('gpt-4 应路由到 openai', () => {
    expect(getProviderByModel('gpt-4')).toBe<Provider>('openai')
  })

  it('custom:xxx:yyy 应路由到 custom', () => {
    expect(getProviderByModel('custom:xxx:yyy')).toBe<Provider>('custom')
  })

  it('应不区分大小写', () => {
    expect(getProviderByModel('GLM-4.6')).toBe<Provider>('zai')
    expect(getProviderByModel('DeepSeek-Chat')).toBe<Provider>('deepseek')
    expect(getProviderByModel('GPT-4')).toBe<Provider>('openai')
    expect(getProviderByModel('CUSTOM:a:b')).toBe<Provider>('custom')
  })
})

describe('getProviderByModel 各厂商前缀映射', () => {
  it('智谱 GLM 系列', () => {
    expect(getProviderByModel('glm-4')).toBe('zai')
    expect(getProviderByModel('chatglm-turbo')).toBe('zai')
  })

  it('阿里通义千问', () => {
    expect(getProviderByModel('qwen-turbo')).toBe('qwen')
  })

  it('月之暗面 Kimi', () => {
    expect(getProviderByModel('moonshot-v1-8k')).toBe('moonshot')
    expect(getProviderByModel('kimi-chat')).toBe('moonshot')
  })

  it('百度文心', () => {
    expect(getProviderByModel('ernie-bot')).toBe('ernie')
  })

  it('科大讯飞星火', () => {
    expect(getProviderByModel('4.0ultra')).toBe('spark')
    expect(getProviderByModel('generalv3.5')).toBe('spark')
    expect(getProviderByModel('lite')).toBe('spark')
  })

  it('MiniMax', () => {
    expect(getProviderByModel('minimax-text')).toBe('minimax')
    expect(getProviderByModel('abab6')).toBe('minimax')
  })

  it('百川', () => {
    expect(getProviderByModel('baichuan-turbo')).toBe('baichuan')
  })

  it('零一万物', () => {
    expect(getProviderByModel('yi-large')).toBe('yi')
    expect(getProviderByModel('yi-medium')).toBe('yi')
  })

  it('腾讯混元', () => {
    expect(getProviderByModel('hunyuan-pro')).toBe('hunyuan')
  })

  it('字节豆包', () => {
    expect(getProviderByModel('doubao-pro')).toBe('doubao')
  })

  it('OpenAI 系列（含 o1/o3/o4）', () => {
    expect(getProviderByModel('gpt-4o')).toBe('openai')
    expect(getProviderByModel('o1-mini')).toBe('openai')
    expect(getProviderByModel('o3')).toBe('openai')
    expect(getProviderByModel('o4-mini')).toBe('openai')
  })

  it('Anthropic Claude', () => {
    expect(getProviderByModel('claude-3-opus')).toBe('anthropic')
  })

  it('Google Gemini', () => {
    expect(getProviderByModel('gemini-1.5-pro')).toBe('google')
  })

  it('Mistral / Mixtral', () => {
    expect(getProviderByModel('mistral-large')).toBe('mistral')
    expect(getProviderByModel('mixtral-8x7b')).toBe('mistral')
  })
})

describe('getProviderByModel 默认值', () => {
  it('未知模型应返回默认 provider（zai）', () => {
    // 源码兜底逻辑：return 'zai'
    expect(getProviderByModel('unknown-model-xyz')).toBe<Provider>('zai')
  })

  it('空字符串应返回默认 provider', () => {
    expect(getProviderByModel('')).toBe<Provider>('zai')
  })

  it('随机字符串应返回默认 provider', () => {
    expect(getProviderByModel('something-not-matched')).toBe<Provider>('zai')
  })
})

describe('parseCustomModel 自定义模型 ID 解析', () => {
  it('标准格式 custom:{providerId}:{modelId} 应正确解析', () => {
    const result = parseCustomModel('custom:abc123:gpt-4')
    expect(result).toEqual({ providerId: 'abc123', modelId: 'gpt-4' })
  })

  it('modelId 含冒号时只 split 前两段', () => {
    // 如 gpt-4:latest 这种实际模型 ID 含冒号的情况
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
