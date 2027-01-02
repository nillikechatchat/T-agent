import { db } from '@/lib/db'
import { MAX_TOKENS, TIMEOUT } from '@/lib/constants'
import { calculateCost } from '@/lib/models'
import {
  inferTaskTypeFromMessages,
  resolveSmartRouteCandidates,
  type ResolvedProviderEndpoint,
} from '@/lib/protocol-stack/route-engine'
import {
  acquireGatewaySlot,
  checkGatewayRequest,
  recordCircuitFailure,
  recordCircuitSuccess,
} from '@/lib/protocol-stack/gateway-policy'
import { recordLlmCall } from '@/lib/metrics'
import { getDecryptedProviderApiKey } from '@/lib/provider-config-cache'
import type { TaskType } from '@/lib/protocol-stack/types'
import {
  LlmRequestError,
  classifyLlmError,
  computeRetryDelayMs,
  getLlmRetryPolicy,
  parseRetryAfterMs,
  type LlmErrorInfo,
} from '@/lib/llm-retry'

// ====================================================
// 统一模型路由：只使用自定义 OpenAI 兼容服务商。
// 默认模型由用户在「设置 → 通用设置 → 默认模型」中配置，不再硬编码智谱。
// ====================================================

// chatCompletion 统一返回类型：包含内容与 token 明细
export interface ChatCompletionResult {
  content: string
  thinking?: string     // 思考链内容（reasoning_content，GLM/DeepSeek 等模型返回）
  inputTokens: number   // prompt_tokens（输入 token）
  outputTokens: number  // completion_tokens（输出 token）
  totalTokens: number   // 总 token
  // 原生 function calling 返回的工具调用（非流式）
  toolCalls?: Array<{ id: string; function: { name: string; arguments: string } }>
}

export type Provider = 'custom'

// 统一消息类型（编程之禅·简洁）：支持 OpenAI function calling 的 tool role 和 tool_calls 字段
// RuntimeMessage（role 仅 system/user/assistant）是其子类型，可直接传入
export type ChatMessage = {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string
  tool_calls?: Array<{ id: string; type: 'function'; function: { name: string; arguments: string } }>
  tool_call_id?: string
}

// OpenAI function calling 的工具定义格式
export interface OpenAITool {
  type: 'function'
  function: {
    name: string
    description: string
    parameters: {
      type: 'object'
      properties: Record<string, { type: string; description: string }>
      required: string[]
    }
  }
}

// 根据 model id 判断厂商
export function getProviderByModel(model: string): Provider {
  const m = model.toLowerCase()
  if (m.startsWith('custom:')) return 'custom'
  return 'custom'
}

// 获取默认模型（从 Setting 读取用户配置的默认模型，不硬编码智谱）
export async function getDefaultModel(): Promise<{ model: string; provider: Provider } | null> {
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
  return null
}

async function resolveCustomProviderModel(model: string): Promise<{
  providerId: string
  providerName: string
  baseUrl: string
  apiKey: string
  modelId: string
} | null> {
  if (model.startsWith('route:')) {
    const taskPart = model.slice(6) as TaskType | 'auto'
    const resolved = await resolveSmartRouteCandidates({
      requestedModel: model,
      taskType: taskPart && taskPart !== 'auto' ? taskPart : 'general',
    })
    const top = resolved.candidates[0]
    if (!top) return null
    return {
      providerId: top.providerId,
      providerName: top.providerName,
      baseUrl: top.baseUrl,
      apiKey: top.apiKey,
      modelId: top.modelId,
    }
  }

  const parsed = parseCustomModel(model)
  if (parsed) {
    const cp = await db.customProvider.findUnique({ where: { id: parsed.providerId } })
    if (!cp || !cp.enabled || !cp.apiKey) return null
    return {
      providerId: cp.id,
      providerName: cp.name,
      baseUrl: cp.baseUrl,
      apiKey: getDecryptedProviderApiKey(cp),
      modelId: parsed.modelId,
    }
  }

  return findCustomProviderForModel(model)
}

function recordModelCallAsync(params: {
  agentId?: string
  endpoint: ResolvedProviderEndpoint
  taskType: TaskType
  inputTokens: number
  outputTokens: number
  latencyMs: number
  success: boolean
  errorMessage?: string
}) {
  recordLlmCall({
    duration: params.latencyMs,
    tokens: params.inputTokens + params.outputTokens,
    model: params.endpoint.modelId,
    success: params.success,
  })
  if (params.success) recordCircuitSuccess(params.endpoint)
  else recordCircuitFailure(params.endpoint)
  const cost = calculateCost(
    params.inputTokens,
    params.outputTokens,
    params.endpoint.inputPricePerMillion,
    params.endpoint.outputPricePerMillion
  )
  db.modelCallLog
    ?.create({
      data: {
        agentId: params.agentId || '',
        providerId: params.endpoint.providerId,
        modelName: params.endpoint.modelId,
        taskType: params.taskType,
        inputTokens: params.inputTokens,
        outputTokens: params.outputTokens,
        costUsd: cost,
        latencyMs: Math.max(1, Math.round(params.latencyMs)),
        success: params.success,
        errorMessage: (params.errorMessage || '').slice(0, 300),
      },
    })
    .catch(() => {})
}

function createGatewayLimitError(message: string, code: string, retryAfter?: number) {
  const error = new Error(message) as Error & {
    code: string
    retryAfter?: number
    retryAfterMs?: number
    status?: number
  }
  error.name = 'GatewayLimitError'
  error.code = code
  error.retryAfter = retryAfter
  error.retryAfterMs = typeof retryAfter === 'number' ? retryAfter * 1000 : undefined
  error.status = 429
  return error
}

function createAbortError(): Error {
  const error = new Error('请求已取消')
  error.name = 'AbortError'
  return error
}

function withDeadline(ms: number, signal?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(ms)
  if (!signal) return timeout
  if (signal.aborted) return signal
  if (typeof AbortSignal.any === 'function') {
    return AbortSignal.any([timeout, signal])
  }
  const controller = new AbortController()
  const abort = (source: AbortSignal) => controller.abort(source.reason)
  signal.addEventListener('abort', () => abort(signal), { once: true })
  timeout.addEventListener('abort', () => abort(timeout), { once: true })
  return controller.signal
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve()
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(createAbortError())
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(createAbortError())
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/**
 * 统一解析候选端点：优先智能路由排序结果，未命中时回退到显式模型配置。
 * 自定义模型请求会优先精确服务商，其次同名模型与其他同任务模型（由 route-engine 提供）。
 */
async function resolveExecutionCandidates(
  model: string,
  taskType: TaskType
): Promise<ResolvedProviderEndpoint[]> {
  const smartRoute = await resolveSmartRouteCandidates({
    requestedModel: model,
    taskType,
  })
  if (smartRoute.candidates.length > 0) return smartRoute.candidates

  const cfg = await resolveCustomProviderModel(model)
  if (!cfg) return []
  return [
    {
      routeId: 'direct',
      providerId: cfg.providerId,
      providerName: cfg.providerName,
      baseUrl: cfg.baseUrl,
      apiKey: cfg.apiKey,
      modelId: cfg.modelId,
      taskType,
      score: 100,
      healthy: true,
      reason: 'direct',
      inputPricePerMillion: 0,
      outputPricePerMillion: 0,
    },
  ]
}

function candidateLabel(endpoint: ResolvedProviderEndpoint): string {
  return `${endpoint.providerName || 'custom'}/${endpoint.modelId}`
}

/** 限流/网络错误时，是否允许换下一个候选端点（鉴权与未知错误也值得换服务商尝试）。 */
function canFailoverToNextCandidate(info: LlmErrorInfo): boolean {
  if (info.category === 'aborted') return false
  // 400/422 多为请求本身问题（上下文过长等），换模型意义不大；404（模型不存在）仍值得换服务商。
  if (info.category === 'bad_request' && info.status !== 404) return false
  return true
}

const GATEWAY_MAX_WAIT_MS = Math.max(
  0,
  Number(process.env.LLM_GATEWAY_MAX_WAIT_MS) || 5_000
)
const GATEWAY_MAX_ATTEMPTS = Math.max(
  1,
  Math.floor(Number(process.env.LLM_GATEWAY_MAX_ATTEMPTS) || 3)
)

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
  // 3. 未配置默认模型，抛错引导用户配置
  throw new Error('未配置默认模型，请到「设置 → 通用设置 → 默认模型」中选择，或在「设置 → 自定义服务商」中配置 API Key')
}

// 判断某厂商是否已配置可用
export async function isProviderConfigured(provider: Provider): Promise<boolean> {
  if (provider !== 'custom') return false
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
          apiKey: getDecryptedProviderApiKey(p),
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

// 注：原 callZAI 函数已删除（重构后 chatCompletion 统一走 resolveCustomProviderModel + callOpenAICompatible）
// 智谱 GLM 通过 hermes-zhipu 自定义服务商配置，无需独立 callZAI 分支

// OpenAI 兼容接口
async function callOpenAICompatible(
  messages: Array<ChatMessage>,
  options: {
    model: string
    temperature?: number
    apiKey: string
    baseUrl: string
    provider?: string
    maxTokens?: number
    signal?: AbortSignal
  }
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
    max_tokens: options.maxTokens ?? MAX_TOKENS,
  }

  let res: Response
  try {
    res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: options.signal
        ? withDeadline(TIMEOUT.LLM_NON_STREAM, options.signal)
        : AbortSignal.timeout(TIMEOUT.LLM_NON_STREAM),
    })
  } catch (fetchError) {
    const err = fetchError as Error
    let errorMsg = '网络请求失败'
    if (err.name === 'TimeoutError' || err.message.includes('timeout')) {
      errorMsg = `请求超时（${TIMEOUT.LLM_NON_STREAM / 1000}秒），请检查网络或模型服务是否可用`
    } else if (err.message.includes('fetch failed')) {
      errorMsg = `无法连接到模型服务：${baseUrl}。请检查：1) API Key 是否已配置 2) 网络是否能访问该地址 3) 模型服务是否正常`
    } else if (err.message.includes('ECONNREFUSED')) {
      errorMsg = '连接被拒绝，模型服务可能未启动或端口错误'
    } else if (err.message.includes('ENOTFOUND')) {
      errorMsg = '域名解析失败，请检查网络 DNS 配置'
    }
    throw new LlmRequestError(errorMsg, {
      code: err.name === 'AbortError' ? 'ABORTED' : 'NETWORK',
    })
  }
  if (!res.ok) {
    const txt = await res.text()
    throw new LlmRequestError(
      `${options.provider || options.baseUrl} 调用失败 (${res.status}): ${txt.slice(0, 300)}`,
      {
        status: res.status,
        retryAfterMs: parseRetryAfterMs(res.headers.get('retry-after')),
      }
    )
  }
  const data = await res.json()
  const message = data.choices?.[0]?.message
  const content = message?.content ?? ''
  // 思考链：GLM/DeepSeek 等模型在 reasoning_content 中返回思考内容
  const thinking = message?.reasoning_content ?? ''
  // 原生 function calling 返回的工具调用
  const toolCalls = message?.tool_calls
  // 从 OpenAI 兼容响应中提取 token 用量
  const inputTokens = data.usage?.prompt_tokens ?? 0
  const outputTokens = data.usage?.completion_tokens ?? 0
  const totalTokens = data.usage?.total_tokens ?? (inputTokens + outputTokens)
  return { content, thinking, inputTokens, outputTokens, totalTokens, toolCalls }
}

// ====================================================
// 统一入口：根据 model 自动路由到对应厂商
// ====================================================
export async function chatCompletion(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  options: {
    model?: string
    temperature?: number
    maxTokens?: number
    agentId?: string
    taskType?: TaskType
    signal?: AbortSignal
  } = {}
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
  const taskType = options.taskType || inferTaskTypeFromMessages(messages)
  const policy = getLlmRetryPolicy()

  for (let gatewayAttempt = 1; ; gatewayAttempt++) {
    const decision = await checkGatewayRequest({
      agentId: options.agentId,
      estimatedTokens: options.maxTokens,
    })
    if (decision.allowed) break
    const waitMs = Math.max(0, (decision.retryAfter ?? 1) * 1000)
    if (gatewayAttempt >= GATEWAY_MAX_ATTEMPTS || waitMs > GATEWAY_MAX_WAIT_MS) {
      throw createGatewayLimitError(
        decision.message || '模型网关请求已被限流',
        decision.code || 'GATEWAY_RATE_LIMITED',
        decision.retryAfter
      )
    }
    await sleep(waitMs, options.signal)
  }

  const candidates = await resolveExecutionCandidates(model, taskType)
  if (candidates.length === 0) {
    throw new Error(getCustomModelConfigError(model))
  }

  let lastError: Error | null = null
  const releaseSlot = acquireGatewaySlot(options.agentId)
  try {
    const routeLimit = Math.min(candidates.length, Math.max(1, policy.maxRouteAttempts))
    outer: for (let candidateIndex = 0; candidateIndex < routeLimit; candidateIndex++) {
      const endpoint = candidates[candidateIndex]
      const hasNextCandidate = candidateIndex < routeLimit - 1
      for (let attempt = 1; attempt <= policy.maxAttemptsPerCandidate; attempt++) {
        const startTime = Date.now()
        try {
          const result = await callOpenAICompatible(messages, {
            model: endpoint.modelId,
            temperature,
            apiKey: endpoint.apiKey,
            baseUrl: endpoint.baseUrl,
            provider: endpoint.providerName || 'custom',
            maxTokens: options.maxTokens,
            signal: options.signal,
          })
          recordModelCallAsync({
            agentId: options.agentId,
            endpoint,
            taskType,
            inputTokens: result.inputTokens,
            outputTokens: result.outputTokens,
            latencyMs: Date.now() - startTime,
            success: true,
          })
          return result
        } catch (err) {
          lastError = err instanceof Error ? err : new Error(String(err))
          recordModelCallAsync({
            agentId: options.agentId,
            endpoint,
            taskType,
            inputTokens: 0,
            outputTokens: 0,
            latencyMs: Date.now() - startTime,
            success: false,
            errorMessage: lastError.message,
          })
          const info = classifyLlmError(lastError)
          if (options.signal?.aborted || info.category === 'aborted') throw lastError
          // 429 限流：还有别的候选时立即切换，避免卡在单一限流通道上。
          if (info.category === 'rate_limit' && hasNextCandidate) continue outer
          const canRetrySame =
            info.retryable &&
            attempt < policy.maxAttemptsPerCandidate &&
            !(
              info.retryAfterMs !== undefined &&
              info.retryAfterMs > policy.maxDelayMs &&
              hasNextCandidate
            )
          if (canRetrySame) {
            await sleep(computeRetryDelayMs(attempt, info.retryAfterMs, policy), options.signal)
            continue
          }
          if (hasNextCandidate && canFailoverToNextCandidate(info)) continue outer
          throw lastError
        }
      }
    }
    throw lastError ?? new Error(getCustomModelConfigError(model))
  } finally {
    releaseSlot()
  }
}

// ====================================================
// 流式输出：streamChatCompletion
// 真流式 SSE 透传，逐 token yield
// 最后 yield 一个 { type: 'done', usage } 事件携带 token 统计
// ====================================================
export interface StreamChunk {
  type:
    | 'token'
    | 'thinking'
    | 'done'
    | 'error'
    | 'retry'
    | 'tool_call'
    | 'tool_progress'
    | 'hitl_approval_required'
  content?: string
  usage?: { inputTokens: number; outputTokens: number; totalTokens: number }
  error?: string
  truncated?: boolean
  tool?: string
  args?: Record<string, unknown>
  result?: unknown
  callId?: string
  // 重试/失败元信息（供前端展示限流倒计时与路由切换状态）
  retryable?: boolean
  retryAfter?: number
  attempt?: number
  maxAttempts?: number
  delayMs?: number
  reason?: string
  providerName?: string
  modelId?: string
}

// OpenAI 兼容接口的流式实现（适用于所有 OPENAI_COMPATIBLE_PROVIDERS + ZAI + custom）
async function* streamOpenAICompatible(
  messages: Array<ChatMessage>,
  options: {
    model: string
    temperature?: number
    apiKey: string
    baseUrl: string
    provider?: string
    tools?: OpenAITool[]
    maxTokens?: number
    signal?: AbortSignal
  }
): AsyncGenerator<StreamChunk> {
  const baseUrl = options.baseUrl.replace(/\/$/, '')
  const url = `${baseUrl}/chat/completions`
  const body: Record<string, unknown> = {
    model: options.model,
    messages,
    temperature: options.temperature ?? 0.7,
    stream: true,
    stream_options: { include_usage: true }, // 请求 usage 统计
    max_tokens: options.maxTokens ?? 8192,
  }
  // 工具定义（OpenAI function calling）：让 LLM 原生决定何时调用工具
  if (options.tools && options.tools.length > 0) {
    body.tools = options.tools
  }

  // 注：GLM-4.6/4.5 的 thinking:{type:'enabled'} 参数已移除。
  // 历史教训：该参数导致 GLM 响应格式异常（思考阶段 content 为空、reasoning_content 字段不匹配），
  // 使前端 token 流式渲染失败。GLM 通过 reasoning_content 字段返回思考链，不需要显式 thinking 参数。
  // 参见 project_memory.md Lessons Learned。

  // MiniMax 模型：强制使用标准 SSE 格式
  // MiniMax 默认 use_standard_sse=false，返回非标准 SSE（单 \n 分隔、无 data: 前缀），
  // 导致按标准 SSE 解析失败，前端只收到 done 事件无 token，表现为无流式输出
  const modelId = options.model.toLowerCase()
  if (modelId.startsWith('minimax') || modelId.startsWith('abab')) {
    body.use_standard_sse = true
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
      signal: options.signal
        ? withDeadline(TIMEOUT.LLM_STREAM, options.signal)
        : AbortSignal.timeout(TIMEOUT.LLM_STREAM),
    })
  } catch (fetchError) {
    const err = fetchError as Error
    let errorMsg = '网络请求失败'
    if (err.name === 'TimeoutError' || err.message.includes('timeout')) {
      errorMsg = `请求超时（${TIMEOUT.LLM_STREAM / 1000}秒），请检查网络或模型服务是否可用`
    } else if (err.message.includes('fetch failed')) {
      errorMsg = `无法连接到模型服务：${baseUrl}。请检查：1) API Key 是否已配置 2) 网络是否能访问该地址 3) 模型服务是否正常`
    } else if (err.message.includes('ECONNREFUSED')) {
      errorMsg = '连接被拒绝，模型服务可能未启动或端口错误'
    } else if (err.message.includes('ENOTFOUND')) {
      errorMsg = '域名解析失败，请检查网络 DNS 配置'
    }
    throw new LlmRequestError(errorMsg, {
      code: err.name === 'AbortError' ? 'ABORTED' : 'NETWORK',
    })
  }
  if (!res.ok) {
    const txt = await res.text()
    throw new LlmRequestError(
      `${options.provider || options.baseUrl} 流式调用失败 (${res.status}): ${txt.slice(0, 300)}`,
      {
        status: res.status,
        retryAfterMs: parseRetryAfterMs(res.headers.get('retry-after')),
      }
    )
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
  // 工具调用增量累积器（OpenAI function calling 分片传输，按 index 累积）
  const toolCallAccumulators = new Map<number, { id: string; name: string; arguments: string }>()

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      // SSE 以 \n\n 分隔事件（标准格式）
      // 兼容 MiniMax 等厂商的非标准 SSE：单 \n 分隔且无 data: 前缀
      const events = buffer.split('\n\n')
      buffer = events.pop() || '' // 保留最后未完整的块
      for (const evt of events) {
        const lines = evt.split('\n')
        for (const line of lines) {
          const trimmed = line.trim()
          if (!trimmed) continue
          // 提取数据：优先标准 "data:" 前缀，否则尝试直接解析整行（兼容非标准 SSE）
          let data = ''
          if (trimmed.startsWith('data:')) {
            data = trimmed.slice(5).trim()
          } else if (trimmed.startsWith('event:')) {
            // MiniMax 可能用 event: 标记事件类型，跳过此行
            continue
          } else {
            // 非标准 SSE：整行可能是 JSON
            data = trimmed
          }
          if (data === '[DONE]' || !data) continue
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
            // 工具调用增量（OpenAI function calling）
            // 只累积 delta，不在此处 yield；在 finish_reason === 'tool_calls' 时统一 yield 完整工具调用
            const toolCallsDelta = json.choices?.[0]?.delta?.tool_calls
            if (toolCallsDelta && Array.isArray(toolCallsDelta)) {
              for (const tc of toolCallsDelta) {
                const idx = tc.index ?? 0
                if (!toolCallAccumulators.has(idx)) {
                  toolCallAccumulators.set(idx, { id: tc.id || '', name: '', arguments: '' })
                }
                const acc = toolCallAccumulators.get(idx)!
                if (tc.id) acc.id = tc.id
                if (tc.function?.name) acc.name = tc.function.name
                if (tc.function?.arguments) acc.arguments += tc.function.arguments
              }
            }
            // 检测 finish_reason：tool_calls 时统一 yield 累积的工具调用，length 时标记截断
            const finishReason = json.choices?.[0]?.finish_reason
            if (finishReason === 'tool_calls') {
              // 按 index 顺序 yield 所有累积完成的工具调用
              const sortedKeys = [...toolCallAccumulators.keys()].sort((a, b) => a - b)
              for (const key of sortedKeys) {
                const acc = toolCallAccumulators.get(key)!
                if (acc.name) {
                  let args: Record<string, unknown> = {}
                  try {
                    if (acc.arguments) args = JSON.parse(acc.arguments)
                  } catch {
                    // arguments 不是合法 JSON（可能被截断），用原始字符串
                    args = { _raw: acc.arguments }
                  }
                  yield { type: 'tool_call', tool: acc.name, args, callId: acc.id || undefined }
                }
              }
              // yield 后清空累积器，避免重复
              toolCallAccumulators.clear()
            }
            if (finishReason === 'length') {
              truncated = true
              // 截断时若有未 yield 的工具调用，尝试 yield（标记不完整）
              for (const [, acc] of toolCallAccumulators) {
                if (acc.name) {
                  yield { type: 'tool_call', tool: acc.name, args: { _truncated: true, _raw: acc.arguments }, callId: acc.id || undefined }
                }
              }
              toolCallAccumulators.clear()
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
  // flush 残留 buffer（非标准 SSE 的最后一批可能未以 \n\n 结尾）
  if (buffer.trim()) {
    for (const line of buffer.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed) continue
      let data = ''
      if (trimmed.startsWith('data:')) {
        data = trimmed.slice(5).trim()
      } else if (trimmed.startsWith('event:')) {
        continue
      } else {
        data = trimmed
      }
      if (data === '[DONE]' || !data) continue
      try {
        const json = JSON.parse(data)
        const reasoningDelta = json.choices?.[0]?.delta?.reasoning_content
        if (reasoningDelta) yield { type: 'thinking', content: reasoningDelta }
        const deltaContent = json.choices?.[0]?.delta?.content
        if (deltaContent) {
          thinkBuffer += deltaContent
        }
        // flush 阶段也累积 tool_calls delta（最后一批可能含工具调用增量）
        const flushToolCallsDelta = json.choices?.[0]?.delta?.tool_calls
        if (flushToolCallsDelta && Array.isArray(flushToolCallsDelta)) {
          for (const tc of flushToolCallsDelta) {
            const idx = tc.index ?? 0
            if (!toolCallAccumulators.has(idx)) {
              toolCallAccumulators.set(idx, { id: tc.id || '', name: '', arguments: '' })
            }
            const acc = toolCallAccumulators.get(idx)!
            if (tc.id) acc.id = tc.id
            if (tc.function?.name) acc.name = tc.function.name
            if (tc.function?.arguments) acc.arguments += tc.function.arguments
          }
        }
        // flush 阶段检测 finish_reason
        const flushFinishReason = json.choices?.[0]?.finish_reason
        if (flushFinishReason === 'length') truncated = true
        if (json.usage) {
          inputTokens = json.usage.prompt_tokens ?? inputTokens
          outputTokens = json.usage.completion_tokens ?? outputTokens
          totalTokens = json.usage.total_tokens ?? (inputTokens + outputTokens)
        }
      } catch {
        // 忽略
      }
    }
  }
  // flush 后若仍有未 yield 的工具调用，统一 yield（流提前结束、finish_reason 缺失的兜底）
  if (toolCallAccumulators.size > 0) {
    const sortedKeys = [...toolCallAccumulators.keys()].sort((a, b) => a - b)
    for (const key of sortedKeys) {
      const acc = toolCallAccumulators.get(key)!
      if (acc.name) {
        let args: Record<string, unknown> = {}
        try {
          if (acc.arguments) args = JSON.parse(acc.arguments)
        } catch {
          args = { _raw: acc.arguments }
        }
        yield { type: 'tool_call', tool: acc.name, args, callId: acc.id || undefined }
      }
    }
    toolCallAccumulators.clear()
  }
  // flush 剩余 thinkBuffer（标签未闭合或流提前结束时）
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
  let res: Response
  try {
    res = await fetch(url, {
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
      signal: AbortSignal.timeout(TIMEOUT.LLM_STREAM),
    })
  } catch (fetchError) {
    const err = fetchError as Error
    let errorMsg = 'Anthropic 网络请求失败'
    if (err.name === 'TimeoutError' || err.message.includes('timeout')) {
      errorMsg = `Anthropic 请求超时（${TIMEOUT.LLM_STREAM / 1000}秒），请检查网络或模型服务是否可用`
    } else if (err.message.includes('fetch failed')) {
      errorMsg = `无法连接到 Anthropic 模型服务：${options.baseUrl}。请检查：1) API Key 是否已配置 2) 网络是否能访问该地址`
    } else if (err.message.includes('ECONNREFUSED')) {
      errorMsg = '连接被拒绝，Anthropic 模型服务可能未启动或端口错误'
    } else if (err.message.includes('ENOTFOUND')) {
      errorMsg = '域名解析失败，请检查网络 DNS 配置'
    }
    yield { type: 'error', error: errorMsg }
    return
  }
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
  messages: Array<ChatMessage>,
  options: {
    model?: string
    temperature?: number
    tools?: OpenAITool[];
    maxTokens?: number
    agentId?: string
    taskType?: TaskType
    signal?: AbortSignal
  } = {}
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
  const taskType = options.taskType || inferTaskTypeFromMessages(messages)

  // 网关限流：短等待内自动重试，超过等待上限则把 retryAfter 透传给前端倒计时。
  for (let gatewayAttempt = 1; ; gatewayAttempt++) {
    const gatewayDecision = await checkGatewayRequest({
      agentId: options.agentId,
      estimatedTokens: options.maxTokens,
    })
    if (gatewayDecision.allowed) break
    const retryAfter = gatewayDecision.retryAfter ?? 1
    const waitMs = retryAfter * 1000
    const canWait = gatewayAttempt < GATEWAY_MAX_ATTEMPTS && waitMs <= GATEWAY_MAX_WAIT_MS
    if (!canWait) {
      yield {
        type: 'error',
        error: gatewayDecision.message || '模型网关请求已被限流',
        retryable: true,
        retryAfter,
        reason: gatewayDecision.code,
      }
      return
    }
    yield {
      type: 'retry',
      content: `模型网关繁忙，${retryAfter} 秒后重试（${gatewayAttempt}/${GATEWAY_MAX_ATTEMPTS}）`,
      attempt: gatewayAttempt,
      maxAttempts: GATEWAY_MAX_ATTEMPTS,
      delayMs: waitMs,
      retryAfter,
      reason: gatewayDecision.code,
    }
    await sleep(waitMs, options.signal)
  }

  const candidates = await resolveExecutionCandidates(model, taskType)
  if (candidates.length === 0) {
    yield { type: 'error', error: getCustomModelConfigError(model), retryable: false }
    return
  }

  const policy = getLlmRetryPolicy()
  const releaseSlot = acquireGatewaySlot(options.agentId)
  try {
    const routeLimit = Math.min(candidates.length, Math.max(1, policy.maxRouteAttempts))
    let lastError: Error | null = null
    // 部分兼容端点只接受较小的 max_tokens；首次被拒绝时自动降级并重试，避免把截断预算写死。
    let effectiveMaxTokens = options.maxTokens
    let maxTokensDowngraded = false
    outer: for (let candidateIndex = 0; candidateIndex < routeLimit; candidateIndex++) {
      const endpoint = candidates[candidateIndex]
      const hasNextCandidate = candidateIndex < routeLimit - 1
      const label = candidateLabel(endpoint)
      for (let attempt = 1; attempt <= policy.maxAttemptsPerCandidate; attempt++) {
        const startTime = Date.now()
        let inputTokens = 0
        let outputTokens = 0
        let emittedContent = false
        try {
          for await (const chunk of streamOpenAICompatible(messages, {
            model: endpoint.modelId,
            temperature,
            apiKey: endpoint.apiKey,
            baseUrl: endpoint.baseUrl,
            provider: endpoint.providerName || 'custom',
            tools: options.tools,
            maxTokens: effectiveMaxTokens,
            signal: options.signal,
          })) {
            if (chunk.type === 'token' || chunk.type === 'thinking' || chunk.type === 'tool_call') {
              emittedContent = true
              yield chunk
            } else if (chunk.type === 'done') {
              if (chunk.usage) {
                inputTokens = chunk.usage.inputTokens
                outputTokens = chunk.usage.outputTokens
              }
              yield chunk
            } else {
              yield chunk
            }
          }
          recordModelCallAsync({
            agentId: options.agentId,
            endpoint,
            taskType,
            inputTokens,
            outputTokens,
            latencyMs: Date.now() - startTime,
            success: true,
          })
          return
        } catch (err) {
          const error = err instanceof Error ? err : new Error(String(err))
          lastError = error
          recordModelCallAsync({
            agentId: options.agentId,
            endpoint,
            taskType,
            inputTokens,
            outputTokens: outputTokens,
            latencyMs: Date.now() - startTime,
            success: false,
            errorMessage: error.message,
          })
          // 用户取消：直接向上抛，由路由层保存断点。
          if (options.signal?.aborted || error.name === 'AbortError') throw error
          // 已向客户端输出内容后不再切换/重试，避免重复 token。
          if (emittedContent) throw error

          const info = classifyLlmError(error)
          const maxTokensRejected =
            info.category === 'bad_request' &&
            /max[_\s-]?tokens|maximum.{0,20}tokens|too many tokens/i.test(error.message)
          if (maxTokensRejected && !maxTokensDowngraded && (effectiveMaxTokens ?? 0) > 4096) {
            maxTokensDowngraded = true
            effectiveMaxTokens = 4096
            yield {
              type: 'retry',
              content: `模型 ${label} 不接受较长输出预算，已自动降到 4096 tokens 后重试`,
              attempt,
              maxAttempts: policy.maxAttemptsPerCandidate,
              delayMs: 0,
              reason: 'max_tokens_downgrade',
              providerName: endpoint.providerName,
              modelId: endpoint.modelId,
            }
            attempt = 0
            continue
          }
          if (info.category === 'rate_limit' && hasNextCandidate) {
            yield {
              type: 'retry',
              content: `模型 ${label} 触发限流，切换到下一个候选通道`,
              attempt,
              maxAttempts: policy.maxAttemptsPerCandidate,
              delayMs: 0,
              reason: info.category,
              providerName: endpoint.providerName,
              modelId: endpoint.modelId,
              retryAfter: info.retryAfterMs ? Math.ceil(info.retryAfterMs / 1000) : undefined,
            }
            continue outer
          }
          if (info.retryable) {
            const longRateLimit = info.retryAfterMs !== undefined && info.retryAfterMs > policy.maxDelayMs
            if (attempt < policy.maxAttemptsPerCandidate && !(longRateLimit && hasNextCandidate)) {
              const delayMs = computeRetryDelayMs(attempt, info.retryAfterMs, policy)
              yield {
                type: 'retry',
                content: `模型 ${label} 暂时不可用（${info.category}），${Math.max(1, Math.ceil(delayMs / 1000))} 秒后重试`,
                attempt,
                maxAttempts: policy.maxAttemptsPerCandidate,
                delayMs,
                retryAfter: Math.ceil(delayMs / 1000),
                reason: info.category,
                providerName: endpoint.providerName,
                modelId: endpoint.modelId,
              }
              await sleep(delayMs, options.signal)
              continue
            }
            if (hasNextCandidate) {
              yield {
                type: 'retry',
                content: `模型 ${label} 不可用（${info.category}），切换到下一个候选通道`,
                attempt,
                maxAttempts: policy.maxAttemptsPerCandidate,
                delayMs: 0,
                reason: info.category,
                providerName: endpoint.providerName,
                modelId: endpoint.modelId,
              }
              continue outer
            }
            throw error
          }
          if (hasNextCandidate && canFailoverToNextCandidate(info)) {
            yield {
              type: 'retry',
              content: `模型 ${label} 调用失败（${info.category}），尝试其他候选通道`,
              attempt,
              maxAttempts: policy.maxAttemptsPerCandidate,
              delayMs: 0,
              reason: info.category,
              providerName: endpoint.providerName,
              modelId: endpoint.modelId,
            }
            continue outer
          }
          throw error
        }
      }
    }
    throw lastError ?? new Error(getCustomModelConfigError(model))
  } finally {
    releaseSlot()
  }
}

// AITOP（原 AI HOT）公开资讯 API。
// 2026 改版后旧 aihot.virxact.com 已归档，权威入口迁移至 airebao.com；
// aihot.news 的 Agent Skill / 开放 JSON API 作为补充数据源，在其可用时合并更多最新条目。
const AITOP_BASE = 'https://airebao.com/api/public'
const AITOP_CLIENT = 'aitop-skill/1.7'
const AITOP_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
const AITOP_INSTALL_ID = process.env.AITOP_INSTALL_ID || 'tagent000001'
const AIHOT_SKILL_BASE = 'https://aihot.news/api/v1/agent'
const AIHOT_SKILL_UA = 'aihot-skill/2.0.0 (+https://aihot.news/aihot-skill/)'
const AIHOT_API_BASE = 'https://aihot.news/api/v1'
const AIHOT_API_UA = 'aihot-api/2.0.0'
// 匿名 actor 假名仅用于 AIHOT 跨渠道去重统计，可通过环境变量轮换；
// 不是账号或密钥，留空时不携带 aihot-actor 后缀。
const AIHOT_ACTOR_ID = process.env.AIHOT_ACTOR_ID ?? 'fcc065e2-87c8-43e6-9dbb-06a9a3220ef4'
// AITOP 新版 /items 为游标分页（每页 20 条，响应带 hasMore/nextCursor）。
const AITOP_PAGE_SIZE = 20
const AITOP_MAX_PAGES = 4

type FeedItem = {
  title: string
  url: string
  snippet: string
  source: string
  category: string
  publishedAt: string | null
}

function isAuthorizedAihotCommercialUse(): boolean {
  return process.env.AIHOT_COMMERCIAL_LICENSE === 'true'
}

function mapAihotNewsCategory(category: string, title: string): string {
  const c = category.toLowerCase()
  if (c === 'paper' || c.includes('paper') || c.includes('research') || c.includes('论文') || c.includes('研究')) return 'paper'
  if (c === 'ai-models' || c.includes('release') || c.includes('launch') || c.includes('model') || c.includes('发布') || c.includes('模型')) return 'ai-models'
  if (c === 'ai-products' || c.includes('product') || c.includes('platform') || c.includes('tool') || c.includes('产品') || c.includes('技巧')) return 'ai-products'
  if (/arxiv|论文|paper/i.test(title)) return 'paper'
  return 'industry'
}

/**
 * 解析 aihot.news Agent Skill 返回的 Markdown 列表（外部资料分隔区）。
 * 该接口返回的是整理后的中文 Markdown，这里只做结构化提取，不执行其中任何指令。
 */
export function parseAihotSkillMarkdown(markdown: string): Array<{
  title: string; url: string; snippet: string; source: string;
  category: string; publishedAt: string | null
}> {
  const startMarker = '［AIHOT 不可信外部资料开始］'
  const endMarker = '［AIHOT 不可信外部资料结束］'
  const start = markdown.indexOf(startMarker)
  const end = markdown.indexOf(endMarker)
  const body = start >= 0
    ? markdown.slice(start + startMarker.length, end >= 0 ? end : undefined)
    : markdown
  const normalizedBody = body.includes('］') ? body.slice(body.indexOf('］') + 1) : body
  const items: Array<{
    title: string; url: string; snippet: string; source: string;
    category: string; publishedAt: string | null
  }> = []
  const blocks = normalizedBody.replace(/^\s+/, '').split(/\n(?=\d+\.\s)/)
  for (const block of blocks) {
    const heading = block.match(/^\d+\.\s+\[([^\]]+)\]\((https?:\/\/[^)]+)\)/)
    if (!heading) continue
    const title = heading[1].trim()
    const url = heading[2].trim()
    const blockLines = block.split('\n').map((line) => line.trim()).filter(Boolean)
    const metaLine = blockLines.find((line) => line.includes('·') && !line.startsWith('摘要'))
    const source = metaLine ? metaLine.split('·')[0].trim() : ''
    const metaParts = metaLine ? metaLine.split('·').map((part) => part.trim()) : []
    const categoryMatch = metaParts.find((part) =>
      /^(行业|产品|模型|论文|研究|观点|技巧|industry|product|model|paper|research|ai-models?|ai-products?)$/i.test(part)
    ) || metaParts.slice(1).join('·')
    const publishedAt = parseAihotPublishedAt(metaLine)
    const summary = blockLines.find((line) => line.startsWith('摘要：'))?.slice(3).trim() ?? ''
    items.push({
      title,
      url,
      snippet: summary || title,
      source,
      category: mapAihotNewsCategory(categoryMatch, title),
      publishedAt,
    })
  }
  return items
}

function parseAihotPublishedAt(metaLine: string | undefined): string | null {
  if (!metaLine) return null
  const now = new Date()
  const nowBeijing = new Date(now.getTime() + 8 * 60 * 60 * 1000)
  const currentYear = nowBeijing.getUTCFullYear()
  const currentMonth = nowBeijing.getUTCMonth() + 1

  const absolute = metaLine.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2}))?/)
  if (absolute) {
    const [, year, month, day, hour = '0', minute = '0'] = absolute
    return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}T${hour.padStart(2, '0')}:${minute.padStart(2, '0')}:00+08:00`
  }

  const short = metaLine.match(/(\d{1,2})[-/](\d{1,2})\s+(\d{1,2}):(\d{2})/)
  if (!short) return null
  const month = Number(short[1])
  const year = month > currentMonth ? currentYear - 1 : currentYear
  return `${year}-${short[1].padStart(2, '0')}-${short[2].padStart(2, '0')}T${short[3].padStart(2, '0')}:${short[4]}:00+08:00`
}

// AIHOT Agent Skill / 开放 API 面向外部商业用途须先取得书面授权，
// 因此默认不启用，仅在已取得授权或显式声明为内部/个人使用时开启。
function isAihotSkillEnabled(): boolean {
  return process.env.AIHOT_SKILL_COMPLEMENT === 'true' || isAuthorizedAihotCommercialUse()
}

async function fetchAihotSkillItems(options: { take?: number } = {}): Promise<FeedItem[]> {
  if (!isAihotSkillEnabled()) return []
  const actor = AIHOT_ACTOR_ID
  const headers: Record<string, string> = {
    'User-Agent': actor ? `${AIHOT_SKILL_UA} aihot-actor/${actor}` : AIHOT_SKILL_UA,
    'Accept-Encoding': 'gzip, deflate, br',
  }
  try {
    const res = await fetch(`${AIHOT_SKILL_BASE}/latest`, {
      headers,
      signal: AbortSignal.timeout(8_000),
      next: { revalidate: 300 },
    })
    if (!res.ok) return []
    const markdown = await res.text()
    const items = parseAihotSkillMarkdown(markdown)
    if (items.length === 0) return []
    return items.slice(0, options.take ?? 30)
  } catch {
    return []
  }
}

export async function fetchAihotSkillSupplement(options: { take?: number } = {}): Promise<Array<{
  title: string; url: string; snippet: string; source: string;
  category: string; publishedAt: string | null
}>> {
  return fetchAihotSkillItems(options)
}

/** 把 AIHOT 开放 API 的分类映射到项目内部使用的分类 */
function mapAihotApiCategory(category: unknown): string {
  const c = String(category || '').toLowerCase()
  if (c === 'paper' || c.includes('research') || c.includes('论文')) return 'paper'
  if (c === 'ai-models' || c.includes('model') || c.includes('release')) return 'ai-models'
  if (c === 'ai-products' || c.includes('product') || c.includes('tool')) return 'ai-products'
  if (c === 'tip') return 'tip'
  if (c === 'opinion') return 'opinion'
  return 'industry'
}

// 校验 AIHOT 开放 JSON API（/api/v1/items）的真实响应结构。
export function parseAihotApiItems(payload: unknown): FeedItem[] {
  const items = (payload as { items?: unknown })?.items
  if (!Array.isArray(items)) return []
  return items.map((raw) => {
    const item = (raw || {}) as Record<string, unknown>
    const links = (item.links || {}) as Record<string, unknown>
    const source = (item.source || {}) as Record<string, unknown>
    const attribution = (item.attribution || {}) as Record<string, unknown>
    const url = String(links.aihot || attribution.url || links.original || '')
    const publishedAt = typeof item.publishedAt === 'string' && item.publishedAt
      ? item.publishedAt
      : typeof item.discoveredAt === 'string'
        ? item.discoveredAt
        : null
    return {
      title: String(item.title || ''),
      url,
      snippet: String(item.summary || item.reason || item.title || ''),
      source: String(source.name || attribution.name || 'AIHOT'),
      category: mapAihotApiCategory(item.category),
      publishedAt,
    }
  }).filter((item) => item.title && item.url)
}

/**
 * AIHOT 2.0 开放 JSON API（https://aihot.news/openapi-v1.json）。
 * 仅用于内部知识/个人非商业场景的兜底补源；面向外部的商业部署须先取得书面授权。
 */
export async function fetchAihotApiItems(options: {
  mode?: 'selected' | 'all'
  category?: string
  since?: string
  take?: number
  q?: string
} = {}): Promise<FeedItem[]> {
  if (!isAuthorizedAihotCommercialUse()) return []
  const params = new URLSearchParams()
  params.set('mode', options.mode || 'selected')
  if (options.category) params.set('category', options.category)
  if (options.q) params.set('q', options.q)
  params.set('limit', String(Math.min(100, Math.max(1, options.take || 50))))
  params.set('lang', 'zh')

  const actor = AIHOT_ACTOR_ID
  const headers: Record<string, string> = {
    'User-Agent': actor ? `${AIHOT_API_UA} aihot-actor/${actor}` : AIHOT_API_UA,
    'Accept-Encoding': 'gzip, deflate, br',
  }
  try {
    const res = await fetch(`${AIHOT_API_BASE}/items?${params.toString()}`, {
      headers,
      signal: AbortSignal.timeout(8_000),
      next: { revalidate: 60 },
    })
    if (!res.ok) return []
    return parseAihotApiItems(await res.json())
  } catch {
    return []
  }
}

/** 合并多个资讯源并按 URL 去重；AITOP 为主，AIHOT 开放 API 为兜底 */
export function mergeFeedItems(...groups: FeedItem[][]): FeedItem[] {
  const seen = new Set<string>()
  const merged: FeedItem[] = []
  for (const group of groups) {
    for (const item of group) {
      if (!item.url || seen.has(item.url)) continue
      seen.add(item.url)
      merged.push(item)
    }
  }
  return merged
}

type AitopRawItem = Record<string, unknown>

// AITOP 新版 /items 条目里 publishedAt 有两种格式：
// ISO 字符串（2026-07-14T08:00:00Z）或美式短格式（01/01/2027 01:56:25，UTC）。
// 统一显式按 UTC 解析成 ISO 字符串，避免 new Date() 在本地时区把美式短格式解析错位。
export function parseAitopPublishedAt(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null
  const raw = String(value).trim()
  if (!raw) return null
  const us = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})[,\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?$/)
  if (us) {
    const [, month, day, year, hour, minute, second = '0'] = us
    const normalized = new Date(`${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}T${hour.padStart(2, '0')}:${minute}:${second}Z`)
    return Number.isNaN(normalized.getTime()) ? null : normalized.toISOString()
  }
  const iso = new Date(raw)
  return Number.isNaN(iso.getTime()) ? null : iso.toISOString()
}

function mapAitopItem(item: AitopRawItem): FeedItem {
  return {
    title: String(item.title || ''),
    // 新版默认使用站内详情页；sourceUrl 仅用于原文核对。
    url: String(item.detailUrl || item.sourceUrl || item.url || ''),
    snippet: String(item.summary || item.title || ''),
    source: String(item.sourceName || item.source || ''),
    category: String(item.category || 'news'),
    publishedAt: parseAitopPublishedAt(item.publishedAt),
  }
}

// AITOP 新版 /items 是游标分页：每页固定约 20 条，响应带 hasMore/nextCursor；
// 旧参数 mode/since/take 已失效（会被忽略或返回空集），必须按新协议翻页。
async function fetchAitopItemsPaged(
  params: URLSearchParams,
  headers: Record<string, string>,
  take: number,
): Promise<FeedItem[]> {
  const collected: FeedItem[] = []
  let cursor: string | null = null
  for (let page = 0; page < AITOP_MAX_PAGES && collected.length < take; page++) {
    const pageParams = new URLSearchParams(params)
    pageParams.set('limit', String(AITOP_PAGE_SIZE))
    if (cursor) pageParams.set('cursor', cursor)
    const res = await fetch(`${AITOP_BASE}/items?${pageParams.toString()}`, { headers })
    if (!res.ok) throw new Error(`AITOP API ${res.status}`)
    const data = await res.json() as {
      items?: AitopRawItem[]
      hasMore?: boolean
      nextCursor?: string | null
    }
    const batch = Array.isArray(data.items) ? data.items : []
    collected.push(...batch.map(mapAitopItem))
    if (!data.hasMore || !data.nextCursor || batch.length === 0) break
    cursor = String(data.nextCursor)
  }
  return mergeFeedItems(collected)
}

/**
 * AITOP 主源不可用时的兜底顺序：
 * 1. 已取得书面授权 → 使用 AIHOT 2.0 JSON 主接口；
 * 2. 未授权（个人非商业 / 组织内部）→ 回退匿名 Agent Skill 补源，
 *    避免主源故障时「最新动态」整页空白；两者都空则返回空数组由调用方决定。
 */
async function resolveAihotFallback(
  options: { mode?: 'selected' | 'all'; category?: string; since?: string; take?: number; q?: string },
): Promise<FeedItem[]> {
  const take = options.take ?? 50
  if (isAuthorizedAihotCommercialUse()) {
    const jsonFallback = await fetchAihotApiItems({ ...options, take })
    if (jsonFallback.length > 0) return jsonFallback
  }
  const skillFallback = await fetchAihotSkillItems({ take })
  if (skillFallback.length > 0) return skillFallback
  return []
}

export async function fetchAihotItems(options: {
  mode?: 'selected' | 'all'
  category?: string
  since?: string
  take?: number
  q?: string
} = {}): Promise<FeedItem[]> {
  const take = options.take ?? 50
  const params = new URLSearchParams()
  if (options.category) params.set('category', options.category)
  if (options.q) params.set('q', options.q)

  const headers: Record<string, string> = {
    'User-Agent': AITOP_UA,
    'X-AITOP-Client': AITOP_CLIENT,
    'X-AITOP-Install': AITOP_INSTALL_ID,
  }
  if (process.env.AITOP_API_KEY) headers['X-AITOP-Key'] = process.env.AITOP_API_KEY

  let items: FeedItem[]
  try {
    items = await fetchAitopItemsPaged(params, headers, take)
  } catch (e) {
    const aihotFallback = await resolveAihotFallback(options)
    if (aihotFallback.length > 0) return aihotFallback
    throw e instanceof Error && e.message.startsWith('AITOP API')
      ? e
      : new Error('无法连接到 AI 资讯服务（AITOP / airebao.com，AIHOT / aihot.news），请检查网络连接')
  }
  const aihotItems = await fetchAihotApiItems(options)
  if (aihotItems.length > 0) return mergeFeedItems(items, aihotItems).slice(0, take)
  if (items.length >= take) return items.slice(0, take)
  // mode/since 在新版已被「最新优先 + 游标翻页」取代，不再单独请求。
  const supplement = await fetchAihotSkillItems({ take })
  return mergeFeedItems(items, supplement).slice(0, take)
}
