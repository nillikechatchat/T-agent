import { db } from '@/lib/db'
import { ALL_MODELS } from '@/lib/models'
import { LRUCache } from '@/lib/cache'
import { FALLBACK_MODEL, MAX_TOKENS } from '@/lib/constants'

// ====================================================
// 通用多厂商模型路由：所有厂商统一走 OpenAI 兼容接口
// 不依赖任何特定 SDK，只需配置 baseUrl + apiKey 即可
// 国产厂商（11家）：智谱GLM、通义千问、月之暗面Kimi、百度文心、讯飞星火、MiniMax、百川、零一万物、腾讯混元、字节豆包、DeepSeek
// 海外厂商（4家）：OpenAI、Anthropic、Google、Mistral
// 自定义服务商：用户可添加任意 OpenAI 兼容 API（OneAPI/LiteLLM/Ollama/OpenRouter 等）
// ====================================================

// chatCompletion 统一返回类型：包含内容与 token 明细
export interface ChatCompletionResult {
  content: string
  thinking?: string     // 思考链内容（reasoning_content，GLM/DeepSeek 等模型返回）
  inputTokens: number   // prompt_tokens（输入 token）
  outputTokens: number  // completion_tokens（输出 token）
  totalTokens: number   // 总 token
}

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
  if (m.startsWith('ernie')) return 'ernie'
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
  return 'zai' // 默认 provider，但实际调用时会检查是否已配置
}

// 获取默认模型（从 Setting 读取用户配置的默认模型，不硬编码智谱）
export async function getDefaultModel(): Promise<{ model: string; provider: Provider } | null> {
  try {
    const setting = await db.setting.findUnique({ where: { key: 'general.defaultModel' } })
    if (setting?.value) {
      const model = setting.value
      const provider = getProviderByModel(model)
      // 检查该 provider 是否已配置
      if (await isProviderConfigured(provider)) {
        return { model, provider }
      }
    }
  } catch {}
  // 遍历所有已配置的 provider，找第一个可用的
  const configs = await loadProviderConfigs()
  for (const [provider, cfg] of configs) {
    if (cfg.apiKey) {
      // 找该 provider 下的第一个模型
      const models = getModelsByProvider(provider)
      if (models.length > 0) {
        return { model: models[0].id, provider: provider as Provider }
      }
    }
  }
  return null // 无可用模型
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

// 按 provider 获取模型列表
export function getModelsByProvider(provider: string) {
  return ALL_MODELS.filter(
    (m) => m.provider === provider && m.available
  )
}

// 判断某厂商是否已配置可用
export async function isProviderConfigured(provider: Provider): Promise<boolean> {
  if (provider === 'zai') {
    // 检查是否配置了 API Key
    const configs = await loadProviderConfigs()
    const cfg = configs.get('zai')
    return !!(cfg && cfg.apiKey) || !!process.env.ZAI_API_KEY || !!process.env.ZHIPU_API_KEY
  }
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
  // 内置 provider 已配置则可用
  if (await isProviderConfigured(provider)) return true
  // 回退：检查自定义服务商是否提供了该模型
  const customProvider = await findCustomProviderForModel(model)
  return !!customProvider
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

// 查找自定义服务商中提供了指定模型 ID 的服务商（用于内置 provider 未配置时的回退）
// 例如：用户在商汤（自定义服务商）配置了 deepseek-chat 模型，但未配置内置 deepseek provider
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
          apiKey: p.apiKey,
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
  let provider: Provider

  if (resolvedModel) {
    provider = getProviderByModel(resolvedModel)
  } else {
    const defaultModel = await getDefaultModel()
    if (!defaultModel) return null
    resolvedModel = defaultModel.model
    provider = defaultModel.provider
  }

  // 自定义服务商
  if (provider === 'custom') {
    const parsed = parseCustomModel(resolvedModel)
    if (!parsed) return null
    const cp = await db.customProvider.findUnique({ where: { id: parsed.providerId } })
    if (!cp || !cp.enabled || !cp.apiKey) return null
    const baseUrl = cp.baseUrl.replace(/\/$/, '')
    return {
      model: parsed.modelId,
      provider: 'custom',
      baseUrl,
      apiKey: cp.apiKey,
      endpoint: `${baseUrl}/chat/completions`,
    }
  }

  // 内置厂商
  const configs = await loadProviderConfigs()
  const cfg = configs.get(provider)
  if (!cfg || !cfg.apiKey) {
    // ZAI 兜底：环境变量
    if (provider === 'zai' && (process.env.ZAI_API_KEY || process.env.ZHIPU_API_KEY)) {
      const apiKey = process.env.ZAI_API_KEY || process.env.ZHIPU_API_KEY!
      const baseUrl = 'https://open.bigmodel.cn/api/paas/v4'
      return {
        model: resolvedModel,
        provider: 'zai',
        baseUrl,
        apiKey,
        endpoint: `${baseUrl}/chat/completions`,
      }
    }
    return null
  }

  const baseUrl = cfg.baseUrl.replace(/\/$/, '')
  return {
    model: resolvedModel,
    provider,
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

// OpenAI 兼容接口（通义千问/Kimi/文心/星火/MiniMax/百川/零一万物/混元/豆包/DeepSeek/OpenAI/Mistral）
async function callOpenAICompatible(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  options: { model: string; temperature?: number; apiKey: string; baseUrl: string; provider?: Provider }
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
  // 如果未指定模型，尝试获取用户配置的默认模型
  let model = options.model
  if (!model) {
    const defaultModel = await getDefaultModel()
    if (defaultModel) {
      model = defaultModel.model
    } else {
      throw new Error('未配置任何可用的模型。请在「设置 → 厂商配置」中配置至少一个服务商的 API Key，或在智能体编辑中选择模型。')
    }
  }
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
    // 回退：查找自定义服务商是否提供了该模型（如商汤提供 deepseek-chat）
    const customProvider = await findCustomProviderForModel(model)
    if (customProvider) {
      return callOpenAICompatible(messages, {
        model: customProvider.modelId,
        temperature,
        apiKey: customProvider.apiKey,
        baseUrl: customProvider.baseUrl,
        provider: 'custom',
      })
    }
    throw new Error(`模型 ${model} 需要配置 ${provider} 厂商的 API Key，请在「设置 → 厂商配置」中填写，或在自定义服务商中添加该模型`)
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
  options: { model: string; temperature?: number; apiKey: string; baseUrl: string; provider?: Provider }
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
      yield { type: 'error', error: '未配置任何可用的模型' }
      return
    }
  }
  const provider = getProviderByModel(model)
  const temperature = options.temperature ?? 0.7

  // ZAI
  if (provider === 'zai') {
    const settings = await db.setting.findMany({ where: { key: { startsWith: 'provider.zai.' } } })
    const cfg: Record<string, string> = {}
    for (const s of settings) {
      const m = s.key.match(/^provider\.zai\.(\w+)$/)
      if (m) cfg[m[1]] = s.value
    }
    const apiKey = cfg.apiKey || process.env.ZAI_API_KEY || process.env.ZHIPU_API_KEY || ''
    const baseUrl = (cfg.baseUrl || 'https://open.bigmodel.cn/api/paas/v4').replace(/\/$/, '')
    if (!apiKey) {
      yield { type: 'error', error: '智谱 GLM 未配置 API Key' }
      return
    }
    yield* streamOpenAICompatible(messages, { model: model || FALLBACK_MODEL, temperature, apiKey, baseUrl, provider: 'zai' })
    return
  }

  // 自定义服务商
  if (provider === 'custom') {
    const parsed = parseCustomModel(model)
    if (!parsed) {
      yield { type: 'error', error: `自定义模型格式错误：${model}` }
      return
    }
    const cp = await db.customProvider.findUnique({ where: { id: parsed.providerId } })
    if (!cp || !cp.enabled || !cp.apiKey) {
      yield { type: 'error', error: `自定义服务商不可用` }
      return
    }
    yield* streamOpenAICompatible(messages, { model: parsed.modelId, temperature, apiKey: cp.apiKey, baseUrl: cp.baseUrl, provider: 'custom' })
    return
  }

  // 其他厂商
  const configs = await loadProviderConfigs()
  const cfg = configs.get(provider)
  if (!cfg || !cfg.apiKey) {
    // 回退：查找自定义服务商是否提供了该模型（如商汤提供 deepseek-chat）
    const customProvider = await findCustomProviderForModel(model)
    if (customProvider) {
      yield* streamOpenAICompatible(messages, {
        model: customProvider.modelId,
        temperature,
        apiKey: customProvider.apiKey,
        baseUrl: customProvider.baseUrl,
        provider: 'custom',
      })
      return
    }
    yield { type: 'error', error: `模型 ${model} 需要配置 ${provider} 厂商的 API Key，或在自定义服务商中添加该模型` }
    return
  }

  if (provider === 'anthropic') {
    yield* streamAnthropic(messages, { model, temperature, apiKey: cfg.apiKey, baseUrl: cfg.baseUrl })
    return
  }

  // Google Gemini 暂不支持流式（走非流式兜底）
  if (provider === 'google') {
    const result = await callGoogle(messages, { model, temperature, apiKey: cfg.apiKey, baseUrl: cfg.baseUrl })
    // 分段 yield 模拟流式
    const chunkSize = 40
    for (let i = 0; i < result.content.length; i += chunkSize) {
      yield { type: 'token', content: result.content.slice(i, i + chunkSize) }
    }
    yield { type: 'done', usage: { inputTokens: result.inputTokens, outputTokens: result.outputTokens, totalTokens: result.totalTokens } }
    return
  }

  if (OPENAI_COMPATIBLE_PROVIDERS.has(provider)) {
    yield* streamOpenAICompatible(messages, { model, temperature, apiKey: cfg.apiKey, baseUrl: cfg.baseUrl, provider })
    return
  }

  // 兜底
  yield { type: 'error', error: `不支持的模型：${model}` }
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
