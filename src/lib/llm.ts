import { db } from '@/lib/db'
import { LRUCache } from '@/lib/cache'
import { FALLBACK_MODEL, HERMES_ZHIPU_MODEL_ID, HERMES_ZHIPU_PROVIDER_ID, MAX_TOKENS } from '@/lib/constants'
import { decryptApiKey, encryptApiKey } from '@/lib/crypto'

// ====================================================
// 统一模型路由：只使用自定义 OpenAI 兼容服务商。
// Hermes 默认服务商由 ensureHermesZhipuProvider 自动维护，默认指向智谱 API。
// ====================================================

// chatCompletion 统一返回类型：包含内容与 token 明细
export interface ChatCompletionResult {
  content: string
  thinking?: string     // 思考链内容（reasoning_content，GLM/DeepSeek 等模型返回）
  inputTokens: number   // prompt_tokens（输入 token）
  outputTokens: number  // completion_tokens（输出 token）
  totalTokens: number   // 总 token
}

export type Provider = 'custom'

interface ProviderConfig {
  apiKey: string
  baseUrl: string
}

const HERMES_ZHIPU_BASE_URL = 'https://open.bigmodel.cn/api/paas/v4'
const HERMES_ZHIPU_MODELS = [
  { id: HERMES_ZHIPU_MODEL_ID, name: 'GLM-4.6', inputPrice: 0.6, outputPrice: 2.2 },
  { id: 'glm-4.5', name: 'GLM-4.5', inputPrice: 0.5, outputPrice: 1.8 },
  { id: 'glm-4-flash', name: 'GLM-4-Flash', inputPrice: 0, outputPrice: 0 },
]

// 缓存配置，避免每次请求都查库（5分钟过期，使用 LRU 缓存层）
const providerConfigCache = new LRUCache<string, Map<string, ProviderConfig>>({
  maxSize: 10,
  defaultTtl: 5 * 60 * 1000,
})

async function loadProviderConfigs(): Promise<Map<string, ProviderConfig>> {
  const cached = providerConfigCache.get('configs')
  if (cached) return cached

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
  providerConfigCache.set('configs', map)
  return map
}

// 清除缓存（设置更新后调用）
export function invalidateProviderConfigCache() {
  providerConfigCache.clear()
}

async function ensureHermesZhipuProvider() {
  const existing = await db.customProvider.findUnique({ where: { id: HERMES_ZHIPU_PROVIDER_ID } })
  const legacyCfg = (await loadProviderConfigs()).get('zai')
  const apiKey = legacyCfg?.apiKey || process.env.ZAI_API_KEY || process.env.ZHIPU_API_KEY || ''
  const baseUrl = (legacyCfg?.baseUrl || HERMES_ZHIPU_BASE_URL).replace(/\/$/, '')
  const data = {
    name: '智谱 Z.AI',
    baseUrl,
    models: JSON.stringify(HERMES_ZHIPU_MODELS),
    enabled: true,
    ...(apiKey ? { apiKey: existing?.apiKey || encryptApiKey(apiKey) } : {}),
  }

  if (existing) {
    const shouldUpdate = existing.name !== data.name || existing.baseUrl !== baseUrl || existing.models !== data.models || !existing.enabled || (!existing.apiKey && apiKey)
    if (shouldUpdate) {
      return db.customProvider.update({ where: { id: HERMES_ZHIPU_PROVIDER_ID }, data })
    }
    return existing
  }

  return db.customProvider.create({
    data: {
      id: HERMES_ZHIPU_PROVIDER_ID,
      ...data,
      apiKey: apiKey ? encryptApiKey(apiKey) : '',
    },
  })
}

// 根据 model id 判断厂商
export function getProviderByModel(model: string): Provider {
  const m = model.toLowerCase()
  if (m.startsWith('custom:')) return 'custom'
  return 'custom'
}

// 获取默认模型（从 Setting 读取用户配置的默认模型，不硬编码智谱）
export async function getDefaultModel(): Promise<{ model: string; provider: Provider } | null> {
  await ensureHermesZhipuProvider()
  try {
    const setting = await db.setting.findUnique({ where: { key: 'general.defaultModel' } })
    if (setting?.value) {
      const model = setting.value
      if (await isModelAvailable(model)) {
        return { model, provider: 'custom' }
      }
    }
  } catch {}
  const customProviders = await getCustomProviderModels()
  for (const provider of customProviders) {
    const firstModel = provider.models[0]
    if (firstModel) {
      return { model: `custom:${provider.providerId}:${firstModel.id}`, provider: 'custom' }
    }
  }
  const hermes = await db.customProvider.findUnique({ where: { id: HERMES_ZHIPU_PROVIDER_ID } })
  if (hermes?.enabled) {
    return { model: FALLBACK_MODEL, provider: 'custom' }
  }
  return null
}

async function resolveCustomProviderModel(model: string): Promise<{
  providerId: string
  providerName: string
  baseUrl: string
  apiKey: string
  modelId: string
} | null> {
  await ensureHermesZhipuProvider()
  const parsed = parseCustomModel(model)
  if (parsed) {
    const cp = await db.customProvider.findUnique({ where: { id: parsed.providerId } })
    if (!cp || !cp.enabled || !cp.apiKey) return null
    return {
      providerId: cp.id,
      providerName: cp.name,
      baseUrl: cp.baseUrl,
      apiKey: decryptApiKey(cp.apiKey),
      modelId: parsed.modelId,
    }
  }

  return findCustomProviderForModel(model)
}

function getCustomModelConfigError(model: string): string {
  if (parseCustomModel(model)) {
    return `模型 ${model} 关联的自定义服务商不可用，请检查服务商是否启用并配置 API Key`
  }
  return `模型 ${model} 未关联到可用的自定义服务商，请在「设置 → 自定义服务商」中添加该模型`
}

/**
 * 统一模型解析：优先使用智能体配置的模型，否则读平台默认模型，最后才 fallback
 * 解决 8 处 `agent.model || FALLBACK_MODEL` 绕过 getDefaultModel 的问题
 */
export async function resolveModel(agentModel?: string): Promise<string> {
  // 1. 智能体明确选了模型就用
  if (agentModel && agentModel.trim()) return agentModel
  // 2. 读平台设置的默认模型
  try {
    const def = await getDefaultModel()
    if (def) return def.model
  } catch {}
  // 3. 最后才 fallback
  return FALLBACK_MODEL
}

// 判断某厂商是否已配置可用
export async function isProviderConfigured(provider: Provider): Promise<boolean> {
  if (provider !== 'custom') return false
  await ensureHermesZhipuProvider()
  const count = await db.customProvider.count({ where: { enabled: true, apiKey: { not: '' } } })
  return count > 0
}

// 判断某 model 是否可用（厂商已配置）
export async function isModelAvailable(model: string): Promise<boolean> {
  return !!(await resolveCustomProviderModel(model))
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

// 查找自定义服务商中提供了指定模型 ID 的服务商，用于兼容历史保存的裸模型 ID。
export async function findCustomProviderForModel(modelId: string): Promise<{
  providerId: string
  providerName: string
  baseUrl: string
  apiKey: string
  modelId: string // 实际传给 API 的模型 ID
} | null> {
  const providers = await db.customProvider.findMany({ where: { enabled: true } })
  for (const p of providers) {
    if (!p.apiKey) continue
    try {
      const models = JSON.parse(p.models || '[]') as Array<{ id: string; name?: string }>
      const found = models.find((m) => m.id === modelId)
      if (found) {
        return {
          providerId: p.id,
          providerName: p.name,
          baseUrl: p.baseUrl,
          apiKey: decryptApiKey(p.apiKey),
          modelId: found.id,
        }
      }
    } catch {}
  }
  return null
}

// 获取所有自定义服务商（供前端展示模型列表）
export async function getCustomProviderModels(): Promise<Array<{
  providerId: string
  providerName: string
  baseUrl: string
  models: Array<{ id: string; name: string; inputPrice?: number; outputPrice?: number }>
  enabled: boolean
}>> {
  const providers = await db.customProvider.findMany({ where: { enabled: true } })
  return providers
    .filter((p) => p.apiKey) // 仅返回已配置 apiKey 的
    .map((p) => ({
      providerId: p.id,
      providerName: p.name,
      baseUrl: p.baseUrl,
      models: JSON.parse(p.models || '[]') as Array<{ id: string; name: string; inputPrice?: number; outputPrice?: number }>,
      enabled: p.enabled,
    }))
}

// ====================================================
// 获取平台配置的模型信息（供 CLI 运行时使用）
// 返回 baseUrl / apiKey / model，CLI 通过环境变量或参数传递给本地 LLM CLI
// ====================================================
export interface PlatformModelConfig {
  model: string
  provider: Provider
  baseUrl: string
  apiKey: string
  // OpenAI 兼容的完整 endpoint（baseUrl + /chat/completions）
  endpoint: string
}

export async function getPlatformModelConfig(model?: string): Promise<PlatformModelConfig | null> {
  let resolvedModel = model
  if (!resolvedModel) {
    const defaultModel = await getDefaultModel()
    if (!defaultModel) return null
    resolvedModel = defaultModel.model
  }

  const cfg = await resolveCustomProviderModel(resolvedModel)
  if (!cfg) return null
  const baseUrl = cfg.baseUrl.replace(/\/$/, '')
  return {
    model: cfg.modelId,
    provider: 'custom',
    baseUrl,
    apiKey: cfg.apiKey,
    endpoint: `${baseUrl}/chat/completions`,
  }
}

// ====================================================
// 各厂商调用实现
// ====================================================

// ZAI（GLM 系列）— 通用 OpenAI 兼容接口（不再依赖 z-ai-web-dev-sdk）
async function callZAI(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  options: { model?: string; temperature?: number }
): Promise<ChatCompletionResult> {
  // 从 Setting 表读取 zai 配置，默认使用智谱开放平台
  const settings = await db.setting.findMany({
    where: { key: { startsWith: 'provider.zai.' } },
  })
  const cfg: Record<string, string> = {}
  for (const s of settings) {
    const m = s.key.match(/^provider\.zai\.(\w+)$/)
    if (m) cfg[m[1]] = s.value
  }
  const apiKey = cfg.apiKey || process.env.ZAI_API_KEY || process.env.ZHIPU_API_KEY || ''
  const baseUrl = (cfg.baseUrl || 'https://open.bigmodel.cn/api/paas/v4').replace(/\/$/, '')

  if (!apiKey) {
    throw new Error('智谱 GLM 未配置 API Key，请在「设置 → 厂商配置」中填写 ZAI API Key，或设置环境变量 ZAI_API_KEY')
  }

  return callOpenAICompatible(messages, {
    model: options.model || FALLBACK_MODEL,
    temperature: options.temperature,
    apiKey,
    baseUrl,
    provider: 'zai',
  })
}

// OpenAI 兼容接口
async function callOpenAICompatible(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  options: { model: string; temperature?: number; apiKey: string; baseUrl: string; provider?: string }
): Promise<ChatCompletionResult> {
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
    signal: AbortSignal.timeout(60000),
  })
  if (!res.ok) {
    const txt = await res.text()
    throw new Error(`${options.provider || options.baseUrl} 调用失败 (${res.status}): ${txt.slice(0, 300)}`)
  }
  const data = await res.json()
  const message = data.choices?.[0]?.message
  const content = message?.content ?? ''
  // 思考链：GLM/DeepSeek 等模型在 reasoning_content 中返回思考内容
  const thinking = message?.reasoning_content ?? ''
  // 从 OpenAI 兼容响应中提取 token 用量
  const inputTokens = data.usage?.prompt_tokens ?? 0
  const outputTokens = data.usage?.completion_tokens ?? 0
  const totalTokens = data.usage?.total_tokens ?? (inputTokens + outputTokens)
  return { content, thinking, inputTokens, outputTokens, totalTokens }
}

// Anthropic（Claude 系列）
async function callAnthropic(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  options: { model: string; temperature?: number; apiKey: string; baseUrl: string }
): Promise<ChatCompletionResult> {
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
      max_tokens: MAX_TOKENS,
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
  const content = data.content?.[0]?.text ?? ''
  // Anthropic usage: { input_tokens, output_tokens }
  const inputTokens = data.usage?.input_tokens ?? 0
  const outputTokens = data.usage?.output_tokens ?? 0
  return { content, inputTokens, outputTokens, totalTokens: inputTokens + outputTokens }
}

// Google Gemini
async function callGoogle(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  options: { model: string; temperature?: number; apiKey: string; baseUrl: string }
): Promise<ChatCompletionResult> {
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
  const content = data.candidates?.[0]?.content?.parts?.[0]?.text ?? ''
  // Gemini usageMetadata: { promptTokenCount, candidatesTokenCount, totalTokenCount }
  const inputTokens = data.usageMetadata?.promptTokenCount ?? 0
  const outputTokens = data.usageMetadata?.candidatesTokenCount ?? 0
  const totalTokens = data.usageMetadata?.totalTokenCount ?? (inputTokens + outputTokens)
  return { content, inputTokens, outputTokens, totalTokens }
}

// ====================================================
// 统一入口：根据 model 自动路由到对应厂商
// ====================================================
export async function chatCompletion(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  options: { model?: string; temperature?: number } = {}
): Promise<ChatCompletionResult> {
  let model = options.model
  if (!model) {
    const defaultModel = await getDefaultModel()
    if (defaultModel) {
      model = defaultModel.model
    } else {
      throw new Error('未配置任何可用的模型。请在「设置 → 自定义服务商」中配置服务商、API Key 和模型。')
    }
  }
  const temperature = options.temperature ?? 0.7
  const cfg = await resolveCustomProviderModel(model)
  if (!cfg) {
    throw new Error(getCustomModelConfigError(model))
  }

  return callOpenAICompatible(messages, {
    model: cfg.modelId,
    temperature,
    apiKey: cfg.apiKey,
    baseUrl: cfg.baseUrl,
    provider: 'custom',
  })
}

// ====================================================
// 流式输出：streamChatCompletion
// 真流式 SSE 透传，逐 token yield
// 最后 yield 一个 { type: 'done', usage } 事件携带 token 统计
// ====================================================
export interface StreamChunk {
  type: 'token' | 'thinking' | 'done' | 'error'
  content?: string
  usage?: { inputTokens: number; outputTokens: number; totalTokens: number }
  error?: string
  truncated?: boolean // 回复是否因 max_tokens 截断
}

// OpenAI 兼容接口的流式实现（适用于所有 OPENAI_COMPATIBLE_PROVIDERS + ZAI + custom）
async function* streamOpenAICompatible(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  options: { model: string; temperature?: number; apiKey: string; baseUrl: string; provider?: string }
): AsyncGenerator<StreamChunk> {
  const baseUrl = options.baseUrl.replace(/\/$/, '')
  const url = `${baseUrl}/chat/completions`
  const body: Record<string, unknown> = {
    model: options.model,
    messages,
    temperature: options.temperature ?? 0.7,
    stream: true,
    stream_options: { include_usage: true }, // 请求 usage 统计
    max_tokens: 8192, // 设置最大输出 token，避免模型默认值过小导致截断
  }

  // GLM-4.6/4.5 系列模型：主动请求开启思考模式
  // 不传此参数，模型可能不返回 reasoning_content，ThinkingBlock 永远不显示
  const modelId = options.model.toLowerCase()
  if (modelId.startsWith('glm-4.6') || modelId.startsWith('glm-4.5')) {
    body.thinking = { type: 'enabled' }
    // 思考模式下 temperature 建议设为 1.0（智谱官方推荐）
    body.temperature = 1.0
  }

  // 网络错误转中文提示，避免英文 "fetch failed" 让用户困惑
  let res: Response
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${options.apiKey}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120000),
    })
  } catch (fetchError) {
    const err = fetchError as Error
    let errorMsg = '网络请求失败'
    if (err.name === 'TimeoutError' || err.message.includes('timeout')) {
      errorMsg = '请求超时（120秒），请检查网络或模型服务是否可用'
    } else if (err.message.includes('fetch failed')) {
      errorMsg = `无法连接到模型服务：${baseUrl}。请检查：1) API Key 是否已配置 2) 网络是否能访问该地址 3) 模型服务是否正常`
    } else if (err.message.includes('ECONNREFUSED')) {
      errorMsg = '连接被拒绝，模型服务可能未启动或端口错误'
    } else if (err.message.includes('ENOTFOUND')) {
      errorMsg = '域名解析失败，请检查网络 DNS 配置'
    }
    yield { type: 'error', error: errorMsg }
    return
  }
  if (!res.ok) {
    const txt = await res.text()
    throw new Error(`${options.provider || options.baseUrl} 流式调用失败 (${res.status}): ${txt.slice(0, 300)}`)
  }
  if (!res.body) throw new Error('响应无 body')

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let inputTokens = 0
  let outputTokens = 0
  let totalTokens = 0
  // think/thinking 文本标签解析（部分模型用文本标签包裹思考内容，而非 reasoning_content）
  // 标签字面量用拼接构造，避免源码中的 think 标签被渲染层处理
  const T_OPEN = '<' + 'think' + '>'
  const T_CLOSE = '<' + '/think' + '>'
  const START_TAGS = [T_OPEN, '<thinking>']
  const END_TAGS = [T_CLOSE, '</thinking>']
  const MAX_START_LEN = Math.max(T_OPEN.length, '<thinking>'.length)
  const MAX_END_LEN = Math.max(T_CLOSE.length, '</thinking>'.length)
  let inThinking = false // 是否在 think 标签内
  let thinkBuffer = '' // 累积缓冲（用于跨 chunk 的标签检测）
  let truncated = false // 是否因 max_tokens 截断

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      // SSE 以 \n\n 分隔事件
      const events = buffer.split('\n\n')
      buffer = events.pop() || '' // 保留最后未完整的块
      for (const evt of events) {
        const lines = evt.split('\n')
        for (const line of lines) {
          const trimmed = line.trim()
          if (!trimmed.startsWith('data:')) continue
          const data = trimmed.slice(5).trim()
          if (data === '[DONE]') continue
          try {
            const json = JSON.parse(data)
            // 思考链增量（GLM/DeepSeek 等模型在 reasoning_content 中返回）
            const reasoningDelta = json.choices?.[0]?.delta?.reasoning_content
            if (reasoningDelta) yield { type: 'thinking', content: reasoningDelta }
            // 内容增量（解析 think/thinking 文本标签，部分模型用文本标签包裹思考内容）
            const deltaContent = json.choices?.[0]?.delta?.content
            if (deltaContent) {
              thinkBuffer += deltaContent
              // 循环处理 buffer 中的标签（标签可能跨 chunk 被截断）
              while (true) {
                if (inThinking) {
                  // 在 thinking 内，寻找结束标签
                  let endIdx = -1
                  let endTag = ''
                  for (const tag of END_TAGS) {
                    const idx = thinkBuffer.indexOf(tag)
                    if (idx !== -1 && (endIdx === -1 || idx < endIdx)) {
                      endIdx = idx
                      endTag = tag
                    }
                  }
                  if (endIdx !== -1) {
                    // 找到结束标签，提取 thinking 内容
                    const thinkContent = thinkBuffer.slice(0, endIdx)
                    if (thinkContent) yield { type: 'thinking', content: thinkContent }
                    thinkBuffer = thinkBuffer.slice(endIdx + endTag.length)
                    inThinking = false
                  } else {
                    // 没找到结束标签，但可能标签被截断
                    // 保留最后 MAX_END_LEN 个字符防止标签被截断
                    if (thinkBuffer.length > MAX_END_LEN) {
                      const toYield = thinkBuffer.slice(0, -MAX_END_LEN)
                      if (toYield) yield { type: 'thinking', content: toYield }
                      thinkBuffer = thinkBuffer.slice(-MAX_END_LEN)
                    }
                    break
                  }
                } else {
                  // 不在 thinking 内，寻找开始标签
                  let startIdx = -1
                  let startTag = ''
                  for (const tag of START_TAGS) {
                    const idx = thinkBuffer.indexOf(tag)
                    if (idx !== -1 && (startIdx === -1 || idx < startIdx)) {
                      startIdx = idx
                      startTag = tag
                    }
                  }
                  if (startIdx !== -1) {
                    // 找到开始标签，先输出标签前的内容作为 token
                    const beforeThink = thinkBuffer.slice(0, startIdx)
                    if (beforeThink) yield { type: 'token', content: beforeThink }
                    thinkBuffer = thinkBuffer.slice(startIdx + startTag.length)
                    inThinking = true
                  } else {
                    // 没找到开始标签，但可能标签被截断
                    // 保留最后 MAX_START_LEN 个字符防止标签被截断
                    if (thinkBuffer.length > MAX_START_LEN) {
                      const toYield = thinkBuffer.slice(0, -MAX_START_LEN)
                      if (toYield) yield { type: 'token', content: toYield }
                      thinkBuffer = thinkBuffer.slice(-MAX_START_LEN)
                    }
                    break
                  }
                }
              }
            }
            // 检测 finish_reason（达到 max_tokens 时为 'length'）
            const finishReason = json.choices?.[0]?.finish_reason
            if (finishReason === 'length') {
              truncated = true
            }
            // usage 统计（最后一帧）
            if (json.usage) {
              inputTokens = json.usage.prompt_tokens ?? 0
              outputTokens = json.usage.completion_tokens ?? 0
              totalTokens = json.usage.total_tokens ?? (inputTokens + outputTokens)
            }
          } catch {
            // 忽略解析错误的帧
          }
        }
      }
    }
  } finally {
    reader.releaseLock()
  }
  // flush 剩余 buffer（标签未闭合或流提前结束时）
  if (thinkBuffer) {
    if (inThinking) {
      yield { type: 'thinking', content: thinkBuffer }
    } else {
      yield { type: 'token', content: thinkBuffer }
    }
  }
  yield { type: 'done', usage: { inputTokens, outputTokens, totalTokens }, truncated }
}

// Anthropic 流式
async function* streamAnthropic(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  options: { model: string; temperature?: number; apiKey: string; baseUrl: string }
): AsyncGenerator<StreamChunk> {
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
      max_tokens: MAX_TOKENS,
      system: systemMsg?.content,
      messages: chatMessages.map((m) => ({ role: m.role, content: m.content })),
      temperature: options.temperature ?? 0.7,
      stream: true,
    }),
    signal: AbortSignal.timeout(120000),
  })
  if (!res.ok) {
    const txt = await res.text()
    throw new Error(`Anthropic 流式调用失败 (${res.status}): ${txt.slice(0, 300)}`)
  }
  if (!res.body) throw new Error('响应无 body')

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let inputTokens = 0
  let outputTokens = 0

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const events = buffer.split('\n\n')
      buffer = events.pop() || ''
      for (const evt of events) {
        const lines = evt.split('\n')
        for (const line of lines) {
          const trimmed = line.trim()
          if (!trimmed.startsWith('data:')) continue
          const data = trimmed.slice(5).trim()
          try {
            const json = JSON.parse(data)
            if (json.type === 'content_block_delta' && json.delta?.text) {
              yield { type: 'token', content: json.delta.text }
            }
            if (json.type === 'message_delta' && json.usage) {
              outputTokens = json.usage.output_tokens ?? outputTokens
            }
            if (json.type === 'message_start' && json.message?.usage) {
              inputTokens = json.message.usage.input_tokens ?? 0
            }
          } catch {
            // 忽略
          }
        }
      }
    }
  } finally {
    reader.releaseLock()
  }
  yield { type: 'done', usage: { inputTokens, outputTokens, totalTokens: inputTokens + outputTokens } }
}

// 统一流式入口：根据 model 自动路由
export async function* streamChatCompletion(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  options: { model?: string; temperature?: number } = {}
): AsyncGenerator<StreamChunk> {
  let model = options.model
  if (!model) {
    const defaultModel = await getDefaultModel()
    if (defaultModel) {
      model = defaultModel.model
    } else {
      yield { type: 'error', error: '未配置任何可用的模型，请先配置自定义服务商、API Key 和模型' }
      return
    }
  }
  const temperature = options.temperature ?? 0.7
  const cfg = await resolveCustomProviderModel(model)
  if (!cfg) {
    yield { type: 'error', error: getCustomModelConfigError(model) }
    return
  }

  yield* streamOpenAICompatible(messages, {
    model: cfg.modelId,
    temperature,
    apiKey: cfg.apiKey,
    baseUrl: cfg.baseUrl,
    provider: 'custom',
  })
}

// webSearch 已移除 ZAI SDK 依赖
// AI 资讯/论文改用 aihot skill API（https://aihot.virxact.com）
// 如需通用 web search，请配置支持 web search 的模型或使用自定义服务商
export async function webSearch(_query: string, _num = 10): Promise<Array<{
  url: string; name: string; snippet: string; host_name: string; rank: number; date: string; favicon: string
}>> {
  // 此函数已废弃，AI 资讯/论文使用 aihot API
  // 保留接口签名以兼容旧代码
  return []
}

// aihot API 客户端（AI 资讯/论文数据源）
const AIHOT_BASE = 'https://aihot.virxact.com'
const AIHOT_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 aihot-skill/0.2.0'

export async function fetchAihotItems(options: {
  mode?: 'selected' | 'all'
  category?: string
  since?: string
  take?: number
  q?: string
} = {}): Promise<Array<{
  title: string; url: string; snippet: string; source: string;
  category: string; publishedAt: string | null
}>> {
  const params = new URLSearchParams()
  params.set('mode', options.mode || 'selected')
  if (options.category) params.set('category', options.category)
  if (options.since) params.set('since', options.since)
  params.set('take', String(options.take || 50))
  if (options.q) params.set('q', options.q)

  const res = await fetch(`${AIHOT_BASE}/api/public/items?${params.toString()}`, {
    headers: { 'User-Agent': AIHOT_UA },
  })
  if (!res.ok) throw new Error(`aihot API ${res.status}`)
  const data = await res.json()
  return (data.items || []).map((item: Record<string, unknown>) => ({
    title: String(item.title || ''),
    url: String(item.url || ''),
    snippet: String(item.summary || item.title || ''),
    source: String(item.source || ''),
    category: String(item.category || 'news'),
    publishedAt: item.publishedAt ? String(item.publishedAt) : null,
  }))
}
