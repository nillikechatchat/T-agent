import { db } from '@/lib/db'
import ZAI from 'z-ai-web-dev-sdk'

// ====================================================
// 多厂商模型路由：按 model id 前缀分发到对应 SDK
// 国产厂商（11家）：智谱GLM(原生)、通义千问、月之暗面Kimi、百度文心、讯飞星火、MiniMax、百川、零一万物、腾讯混元、字节豆包、DeepSeek
// 海外厂商（4家）：OpenAI、Anthropic、Google、Mistral
// 自定义服务商：用户可添加任意 OpenAI 兼容 API（OneAPI/LiteLLM/Ollama/OpenRouter 等）
// 除 GLM 走 z-ai-web-dev-sdk 外，其余均兼容 OpenAI 接口格式
// ====================================================

export type Provider =
  | 'zai' | 'qwen' | 'moonshot' | 'ernie' | 'spark'
  | 'minimax' | 'baichuan' | 'yi' | 'hunyuan' | 'doubao'
  | 'deepseek'
  | 'openai' | 'anthropic' | 'google' | 'mistral'
  | 'custom'  // 自定义 OpenAI 兼容服务商

// OpenAI 兼容的厂商（直接复用 callOpenAICompatible）
const OPENAI_COMPATIBLE_PROVIDERS: Set<Provider> = new Set([
  'qwen', 'moonshot', 'ernie', 'spark',
  'minimax', 'baichuan', 'yi', 'hunyuan', 'doubao',
  'deepseek', 'openai', 'mistral',
])

interface ProviderConfig {
  apiKey: string
  baseUrl: string
}

// 缓存配置，避免每次请求都查库（5分钟过期）
let configCache: { data: Map<string, ProviderConfig>; ts: number } | null = null
const CACHE_TTL = 5 * 60 * 1000

async function loadProviderConfigs(): Promise<Map<string, ProviderConfig>> {
  if (configCache && Date.now() - configCache.ts < CACHE_TTL) {
    return configCache.data
  }
  const settings = await db.setting.findMany({
    where: { category: 'provider' },
  })
  const map = new Map<string, ProviderConfig>()
  for (const s of settings) {
    const m = s.key.match(/^provider\.(\w+)\.(apiKey|baseUrl)$/)
    if (!m) continue
    const [, provider, field] = m
    if (!map.has(provider)) map.set(provider, { apiKey: '', baseUrl: '' })
    const cfg = map.get(provider)!
    if (field === 'apiKey') cfg.apiKey = s.value
    else cfg.baseUrl = s.value
  }
  configCache = { data: map, ts: Date.now() }
  return map
}

// 清除缓存（设置更新后调用）
export function invalidateProviderConfigCache() {
  configCache = null
}

// 根据 model id 判断厂商
export function getProviderByModel(model: string): Provider {
  const m = model.toLowerCase()
  // 自定义服务商：格式 custom:{providerId}:{modelId}
  if (m.startsWith('custom:')) return 'custom'
  // 智谱 GLM
  if (m.startsWith('glm-') || m.startsWith('chatglm')) return 'zai'
  // 阿里通义千问
  if (m.startsWith('qwen')) return 'qwen'
  // 月之暗面 Kimi
  if (m.startsWith('moonshot-') || m.startsWith('kimi')) return 'moonshot'
  // 百度文心
  if (m.startsWith('ernie-') || m.startsWith('ernie')) return 'ernie'
  // 科大讯飞星火（4.0Ultra, generalv3.5, generalv3, lite）
  if (m.startsWith('4.0ultra') || m.startsWith('generalv') || m === 'lite') return 'spark'
  // MiniMax
  if (m.startsWith('minimax-') || m.startsWith('abab')) return 'minimax'
  // 百川
  if (m.startsWith('baichuan')) return 'baichuan'
  // 零一万物
  if (m.startsWith('yi-') || m.startsWith('yi-large') || m.startsWith('yi-medium') || m.startsWith('yi-spark')) return 'yi'
  // 腾讯混元
  if (m.startsWith('hunyuan')) return 'hunyuan'
  // 字节豆包
  if (m.startsWith('doubao')) return 'doubao'
  // DeepSeek
  if (m.startsWith('deepseek')) return 'deepseek'
  // OpenAI
  if (m.startsWith('gpt-') || m.startsWith('o1') || m.startsWith('o3') || m.startsWith('o4')) return 'openai'
  // Anthropic
  if (m.startsWith('claude-')) return 'anthropic'
  // Google
  if (m.startsWith('gemini-')) return 'google'
  // Mistral
  if (m.startsWith('mistral-') || m.startsWith('mixtral-')) return 'mistral'
  return 'zai' // 默认走 ZAI
}

// 判断某厂商是否已配置可用
export async function isProviderConfigured(provider: Provider): Promise<boolean> {
  if (provider === 'zai') return true // ZAI 在当前环境默认可用
  if (provider === 'custom') return true // 自定义服务商有独立的启用判断
  const configs = await loadProviderConfigs()
  const cfg = configs.get(provider)
  return !!(cfg && cfg.apiKey)
}

// 判断某 model 是否可用（厂商已配置）
export async function isModelAvailable(model: string): Promise<boolean> {
  const provider = getProviderByModel(model)
  if (provider === 'custom') {
    // 解析 custom:{providerId}:{modelId}，检查对应自定义服务商是否已配置 apiKey 且 enabled
    const parsed = parseCustomModel(model)
    if (!parsed) return false
    const cp = await db.customProvider.findUnique({ where: { id: parsed.providerId } })
    return !!(cp && cp.enabled && cp.apiKey)
  }
  return isProviderConfigured(provider)
}

// 解析自定义模型 ID：custom:{providerId}:{modelId} → { providerId, modelId }
export function parseCustomModel(modelId: string): { providerId: string; modelId: string } | null {
  // 格式：custom:{cuid}:{actualModelId}
  // actualModelId 可能含冒号（如 gpt-4:latest），所以只 split 前两段
  const rest = modelId.startsWith('custom:') ? modelId.slice(7) : null
  if (!rest) return null
  const colonIdx = rest.indexOf(':')
  if (colonIdx === -1) return null
  const providerId = rest.slice(0, colonIdx)
  const modelPart = rest.slice(colonIdx + 1)
  if (!providerId || !modelPart) return null
  return { providerId, modelId: modelPart }
}

// 获取所有自定义服务商（供前端展示模型列表）
export async function getCustomProviderModels(): Promise<Array<{
  providerId: string
  providerName: string
  baseUrl: string
  models: Array<{ id: string; name: string }>
  enabled: boolean
}>> {
  const providers = await db.customProvider.findMany({ where: { enabled: true } })
  return providers
    .filter((p) => p.apiKey) // 仅返回已配置 apiKey 的
    .map((p) => ({
      providerId: p.id,
      providerName: p.name,
      baseUrl: p.baseUrl,
      models: JSON.parse(p.models || '[]') as Array<{ id: string; name: string }>,
      enabled: p.enabled,
    }))
}

// ====================================================
// 各厂商调用实现
// ====================================================

// ZAI（GLM 系列）— 通过 z-ai-web-dev-sdk
async function callZAI(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  options: { model?: string; temperature?: number }
): Promise<string> {
  const zai = await ZAI.create()
  const completion = await zai.chat.completions.create({
    model: options.model || 'glm-4.6',
    messages,
    temperature: options.temperature ?? 0.7,
    thinking: { type: 'disabled' },
  })
  return completion.choices[0]?.message?.content ?? ''
}

// OpenAI 兼容接口（通义千问/Kimi/文心/星火/MiniMax/百川/零一万物/混元/豆包/DeepSeek/OpenAI/Mistral）
async function callOpenAICompatible(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  options: { model: string; temperature?: number; apiKey: string; baseUrl: string; provider?: Provider }
): Promise<string> {
  const baseUrl = options.baseUrl.replace(/\/$/, '')
  const url = `${baseUrl}/chat/completions`
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${options.apiKey}`,
  }
  // MiniMax 需要 group-id 在 header（实际通过 baseUrl 已含，这里兼容标准格式）
  const body: Record<string, unknown> = {
    model: options.model,
    messages,
    temperature: options.temperature ?? 0.7,
  }

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    const txt = await res.text()
    throw new Error(`${options.provider || options.baseUrl} 调用失败 (${res.status}): ${txt.slice(0, 300)}`)
  }
  const data = await res.json()
  return data.choices?.[0]?.message?.content ?? ''
}

// Anthropic（Claude 系列）
async function callAnthropic(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  options: { model: string; temperature?: number; apiKey: string; baseUrl: string }
): Promise<string> {
  const systemMsg = messages.find((m) => m.role === 'system')
  const chatMessages = messages.filter((m) => m.role !== 'system')
  const url = `${options.baseUrl.replace(/\/$/, '')}/v1/messages`
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': options.apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: options.model,
      max_tokens: 4096,
      system: systemMsg?.content,
      messages: chatMessages.map((m) => ({ role: m.role, content: m.content })),
      temperature: options.temperature ?? 0.7,
    }),
  })
  if (!res.ok) {
    const txt = await res.text()
    throw new Error(`Anthropic 调用失败 (${res.status}): ${txt.slice(0, 300)}`)
  }
  const data = await res.json()
  return data.content?.[0]?.text ?? ''
}

// Google Gemini
async function callGoogle(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  options: { model: string; temperature?: number; apiKey: string; baseUrl: string }
): Promise<string> {
  const systemMsg = messages.find((m) => m.role === 'system')
  const contents = messages
    .filter((m) => m.role !== 'system')
    .map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }))
  const url = `${options.baseUrl.replace(/\/$/, '')}/v1beta/models/${options.model}:generateContent?key=${options.apiKey}`
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents,
      systemInstruction: systemMsg ? { parts: [{ text: systemMsg.content }] } : undefined,
      generationConfig: { temperature: options.temperature ?? 0.7 },
    }),
  })
  if (!res.ok) {
    const txt = await res.text()
    throw new Error(`Google 调用失败 (${res.status}): ${txt.slice(0, 300)}`)
  }
  const data = await res.json()
  return data.candidates?.[0]?.content?.parts?.[0]?.text ?? ''
}

// ====================================================
// 统一入口：根据 model 自动路由到对应厂商
// ====================================================
export async function chatCompletion(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  options: { model?: string; temperature?: number } = {}
): Promise<string> {
  const model = options.model || 'glm-4.6'
  const provider = getProviderByModel(model)
  const temperature = options.temperature ?? 0.7

  // ZAI 走原生 SDK
  if (provider === 'zai') {
    return callZAI(messages, { model, temperature })
  }

  // 自定义服务商：解析 custom:{providerId}:{modelId}
  if (provider === 'custom') {
    const parsed = parseCustomModel(model)
    if (!parsed) {
      throw new Error(`自定义模型格式错误，应为 custom:{服务商ID}:{模型ID}，实际：${model}`)
    }
    const cp = await db.customProvider.findUnique({ where: { id: parsed.providerId } })
    if (!cp) {
      throw new Error(`自定义服务商不存在（ID: ${parsed.providerId}）`)
    }
    if (!cp.enabled) {
      throw new Error(`自定义服务商「${cp.name}」已禁用`)
    }
    if (!cp.apiKey) {
      throw new Error(`自定义服务商「${cp.name}」未配置 API Key`)
    }
    return callOpenAICompatible(messages, {
      model: parsed.modelId, // 传给 API 的是真实 model id，不含 custom: 前缀
      temperature,
      apiKey: cp.apiKey,
      baseUrl: cp.baseUrl,
      provider: 'custom',
    })
  }

  // 其他厂商需要配置 API Key
  const configs = await loadProviderConfigs()
  const cfg = configs.get(provider)
  if (!cfg || !cfg.apiKey) {
    throw new Error(`模型 ${model} 需要配置 ${provider} 厂商的 API Key，请在「设置 → 厂商配置」中填写`)
  }

  // Anthropic 专用接口
  if (provider === 'anthropic') {
    return callAnthropic(messages, { model, temperature, apiKey: cfg.apiKey, baseUrl: cfg.baseUrl })
  }

  // Google Gemini 专用接口
  if (provider === 'google') {
    return callGoogle(messages, { model, temperature, apiKey: cfg.apiKey, baseUrl: cfg.baseUrl })
  }

  // OpenAI 兼容接口（所有国产厂商 + OpenAI + Mistral + DeepSeek）
  if (OPENAI_COMPATIBLE_PROVIDERS.has(provider)) {
    return callOpenAICompatible(messages, { model, temperature, apiKey: cfg.apiKey, baseUrl: cfg.baseUrl, provider })
  }

  // 兜底
  return callZAI(messages, { model, temperature })
}

// 保留 webSearch（仅 ZAI 支持）
export async function webSearch(query: string, num = 10) {
  const zai = await ZAI.create()
  const results = await zai.functions.invoke('web_search', { query, num })
  return results as Array<{
    url: string
    name: string
    snippet: string
    host_name: string
    rank: number
    date: string
    favicon: string
  }>
}
