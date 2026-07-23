import { describe, expect, it } from 'vitest'
import { parseAgentCardData, parseModelProviderData, parseModelRouteData } from '@/lib/protocol-stack/types'

describe('parseAgentCardData', () => {
  it('should accept valid agent card data', () => {
    expect(parseAgentCardData({
      name: 'test-agent',
      description: 'A test agent',
      version: '1.0.0',
      url: 'https://example.com',
      skills: [{ id: 's1', name: 'search', description: 'Search the web' }],
      capabilities: ['chat', 'tool_call'],
      authType: 'none',
      authConfig: {},
    })).toEqual(expect.objectContaining({ name: 'test-agent', authType: 'none' }))
  })

  it('should reject missing or empty name', () => {
    expect(parseAgentCardData({})).toBeNull()
    expect(parseAgentCardData({ name: '' })).toBeNull()
    expect(parseAgentCardData({ name: 123 })).toBeNull()
  })

  it('should reject invalid authType', () => {
    expect(parseAgentCardData({ name: 'test', authType: 'invalid' })).toBeNull()
  })
})

describe('parseModelProviderData', () => {
  it('should accept valid provider data', () => {
    expect(parseModelProviderData({
      name: 'OpenAI',
      type: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'sk-xxx',
      models: [{ id: 'gpt-4', name: 'GPT-4', maxTokens: 8192, inputPricePer1k: 0.03, outputPricePer1k: 0.06 }],
    })).toEqual(expect.objectContaining({ name: 'OpenAI', type: 'openai' }))
  })

  it('should reject invalid provider type', () => {
    expect(parseModelProviderData({ name: 'test', type: 'invalid' })).toBeNull()
  })

  it('should reject missing name', () => {
    expect(parseModelProviderData({ type: 'openai' })).toBeNull()
  })
})

describe('parseModelRouteData', () => {
  it('should accept valid route data', () => {
    expect(parseModelRouteData({
      name: 'code-route',
      taskType: 'code',
      providerId: 'p1',
      modelName: 'gpt-4',
      priority: 10,
      maxTokens: 4096,
      temperature: 0.3,
    })).toEqual(expect.objectContaining({ name: 'code-route', taskType: 'code' }))
  })

  it('should reject invalid task type', () => {
    expect(parseModelRouteData({ name: 'test', taskType: 'invalid', providerId: 'p1', modelName: 'm1' })).toBeNull()
  })

  it('should reject missing required fields', () => {
    expect(parseModelRouteData({ name: 'test', taskType: 'code' })).toBeNull()
    expect(parseModelRouteData({ name: 'test', taskType: 'code', providerId: 'p1' })).toBeNull()
  })
})
