import { db } from '@/lib/db'
import { createNamedLogger } from '@/lib/logger'
import { redisIncrWindow } from '@/lib/redis-store'

const logger = createNamedLogger('gateway-policy')

const DEFAULT_AGENT_RPM = 60
const DEFAULT_AGENT_CONCURRENCY = 8
const DEFAULT_GLOBAL_RPM = 600
const DEFAULT_CIRCUIT_FAILURES = 5
const DEFAULT_CIRCUIT_COOLDOWN_MS = 30_000
const MAX_STORE_ENTRIES = 10_000

type GatewayDecisionCode =
  | 'GATEWAY_RATE_LIMITED'
  | 'GATEWAY_CONCURRENCY_LIMITED'
  | 'GATEWAY_TOKEN_BUDGET_EXCEEDED'
  | 'GATEWAY_COST_BUDGET_EXCEEDED'

export interface GatewayDecision {
  allowed: boolean
  code?: GatewayDecisionCode
  message?: string
  retryAfter?: number
  remaining?: number
  limit?: number
}

interface RateWindow {
  count: number
  resetAt: number
}

interface CircuitState {
  consecutiveFailures: number
  openedUntil: number
  lastFailureAt: number
}

export interface CircuitSnapshot {
  key: string
  state: 'closed' | 'open' | 'half_open'
  consecutiveFailures: number
  openedUntil: number | null
  retryAfter: number
}

const globalForGateway = globalThis as unknown as {
  __tagentGatewayRateWindows?: Map<string, RateWindow>
  __tagentGatewayConcurrency?: Map<string, number>
  __tagentGatewayCircuits?: Map<string, CircuitState>
  __tagentGatewayLastCleanup?: number
}

const rateWindows = globalForGateway.__tagentGatewayRateWindows ?? new Map<string, RateWindow>()
const concurrency = globalForGateway.__tagentGatewayConcurrency ?? new Map<string, number>()
const circuits = globalForGateway.__tagentGatewayCircuits ?? new Map<string, CircuitState>()

if (process.env.NODE_ENV !== 'production') {
  globalForGateway.__tagentGatewayRateWindows = rateWindows
  globalForGateway.__tagentGatewayConcurrency = concurrency
  globalForGateway.__tagentGatewayCircuits = circuits
}

function positiveEnv(name: string, fallback: number): number {
  const value = Number(process.env[name])
  return Number.isFinite(value) && value > 0 ? value : fallback
}

function nonNegativeEnv(name: string, fallback: number): number {
  const value = Number(process.env[name])
  return Number.isFinite(value) && value >= 0 ? value : fallback
}

export function getGatewayPolicyConfig() {
  return {
    agentRpm: positiveEnv('GATEWAY_AGENT_RPM', DEFAULT_AGENT_RPM),
    agentConcurrency: positiveEnv('GATEWAY_AGENT_CONCURRENCY', DEFAULT_AGENT_CONCURRENCY),
    globalRpm: positiveEnv('GATEWAY_GLOBAL_RPM', DEFAULT_GLOBAL_RPM),
    agentDailyTokenBudget: nonNegativeEnv('GATEWAY_AGENT_DAILY_TOKEN_BUDGET', 0),
    dailyCostBudgetCny: nonNegativeEnv('GATEWAY_DAILY_COST_BUDGET_CNY', 0),
    circuitFailureThreshold: positiveEnv('GATEWAY_CIRCUIT_FAILURES', DEFAULT_CIRCUIT_FAILURES),
    circuitCooldownMs: positiveEnv('GATEWAY_CIRCUIT_COOLDOWN_MS', DEFAULT_CIRCUIT_COOLDOWN_MS),
  }
}

function enforceStoreLimit<K, V>(store: Map<K, V>): void {
  while (store.size > MAX_STORE_ENTRIES) {
    const oldestKey = store.keys().next().value
    if (oldestKey === undefined) break
    store.delete(oldestKey)
  }
}

function cleanup(now: number): void {
  const lastCleanup = globalForGateway.__tagentGatewayLastCleanup ?? 0
  if (now - lastCleanup < 60_000) return
  globalForGateway.__tagentGatewayLastCleanup = now
  for (const [key, entry] of rateWindows) {
    if (entry.resetAt <= now) rateWindows.delete(key)
  }
  for (const [key, entry] of circuits) {
    if (entry.openedUntil <= now && now - entry.lastFailureAt > 24 * 60 * 60_000) {
      circuits.delete(key)
    }
  }
  for (const [key, active] of concurrency) {
    if (active <= 0) concurrency.delete(key)
  }
}

function retryAfterSeconds(resetAt: number, now: number): number {
  return Math.max(1, Math.ceil((resetAt - now) / 1000))
}

/** 进程内固定窗口计数（Redis 不可用时的回退实现） */
function incrementRateWindow(key: string, now: number): number {
  const current = rateWindows.get(key)
  if (!current || current.resetAt <= now) {
    rateWindows.set(key, { count: 1, resetAt: now + 60_000 })
    enforceStoreLimit(rateWindows)
    return 1
  }
  current.count++
  return current.count
}

function deny(
  code: GatewayDecisionCode,
  message: string,
  retryAfter?: number,
  remaining = 0,
  limit?: number,
): GatewayDecision {
  return { allowed: false, code, message, retryAfter, remaining, limit }
}

export async function checkGatewayRequest(options: {
  agentId?: string
  estimatedTokens?: number
  now?: number
}): Promise<GatewayDecision> {
  const config = getGatewayPolicyConfig()
  const now = options.now ?? Date.now()
  cleanup(now)

  if (options.agentId) {
    const key = `agent:${options.agentId}`
    const shared = await redisIncrWindow(`tagent:gateway:rpm:${key}`, 60_000)
    const count = shared?.count ?? incrementRateWindow(key, now)
    const resetAt = shared ? now + shared.ttlMs : (rateWindows.get(key)?.resetAt ?? now + 60_000)
    if (count > config.agentRpm) {
      return deny(
        'GATEWAY_RATE_LIMITED',
        `当前智能体模型调用过于频繁，请 ${retryAfterSeconds(resetAt, now)} 秒后重试`,
        retryAfterSeconds(resetAt, now),
        0,
        config.agentRpm,
      )
    }

    const active = concurrency.get(key) ?? 0
    if (active >= config.agentConcurrency) {
      return deny(
        'GATEWAY_CONCURRENCY_LIMITED',
        '当前智能体并发模型调用已达上限，请等待正在执行的请求完成',
        2,
        0,
        config.agentConcurrency,
      )
    }
  }

  const globalKey = 'global:all'
  const sharedGlobal = await redisIncrWindow(`tagent:gateway:rpm:${globalKey}`, 60_000)
  const globalCount = sharedGlobal?.count ?? incrementRateWindow(globalKey, now)
  const globalResetAt = sharedGlobal ? now + sharedGlobal.ttlMs : (rateWindows.get(globalKey)?.resetAt ?? now + 60_000)
  if (globalCount > config.globalRpm) {
    return deny(
      'GATEWAY_RATE_LIMITED',
      '平台模型调用过于频繁，请稍后重试',
      retryAfterSeconds(globalResetAt, now),
      0,
      config.globalRpm,
    )
  }

  const tokenBudget = config.agentDailyTokenBudget
  const costBudget = config.dailyCostBudgetCny
  if ((tokenBudget <= 0 || !options.agentId) && costBudget <= 0) {
    return {
      allowed: true,
      remaining: config.agentRpm,
      limit: config.agentRpm,
    }
  }

  try {
    const since = new Date(now - 24 * 60 * 60_000)
    if (tokenBudget > 0 && options.agentId) {
      const result = await db.modelCallLog.aggregate({
        where: { agentId: options.agentId, createdAt: { gte: since } },
        _sum: { inputTokens: true, outputTokens: true },
      })
      const used = (result._sum.inputTokens ?? 0) + (result._sum.outputTokens ?? 0)
      const estimated = Math.max(0, options.estimatedTokens ?? 0)
      if (used + estimated > tokenBudget) {
        return deny(
          'GATEWAY_TOKEN_BUDGET_EXCEEDED',
          `当前智能体 24 小时 Token 预算不足（已用 ${used} / ${tokenBudget}）`,
          60,
          Math.max(0, tokenBudget - used),
          tokenBudget,
        )
      }
    }

    if (costBudget > 0) {
      const result = await db.modelCallLog.aggregate({
        where: { createdAt: { gte: since } },
        _sum: { costUsd: true },
      })
      const used = result._sum.costUsd ?? 0
      if (used >= costBudget) {
        return deny(
          'GATEWAY_COST_BUDGET_EXCEEDED',
          '平台 24 小时模型成本预算已用尽，请联系管理员调整预算',
          60,
          0,
          costBudget,
        )
      }
    }
  } catch (error) {
    logger.warn('网关预算检查失败，按 fail-open 策略放行', {
      error: error instanceof Error ? error.message : String(error),
      agentId: options.agentId,
    })
  }

  return { allowed: true, remaining: config.agentRpm, limit: config.agentRpm }
}

export function acquireGatewaySlot(agentId?: string): () => void {
  if (!agentId) return () => {}
  const key = `agent:${agentId}`
  concurrency.set(key, (concurrency.get(key) ?? 0) + 1)
  enforceStoreLimit(concurrency)
  let released = false
  return () => {
    if (released) return
    released = true
    const next = Math.max(0, (concurrency.get(key) ?? 1) - 1)
    if (next === 0) concurrency.delete(key)
    else concurrency.set(key, next)
  }
}

export function getCircuitKey(endpoint: { providerId: string; modelId: string }): string {
  return `${endpoint.providerId}::${endpoint.modelId}`
}

export function isCircuitOpen(endpoint: { providerId: string; modelId: string }, now = Date.now()): boolean {
  const state = circuits.get(getCircuitKey(endpoint))
  return Boolean(state && state.openedUntil > now)
}

export function recordCircuitSuccess(endpoint: { providerId: string; modelId: string }): void {
  circuits.delete(getCircuitKey(endpoint))
}

export function recordCircuitFailure(
  endpoint: { providerId: string; modelId: string },
  now = Date.now(),
): CircuitState {
  const config = getGatewayPolicyConfig()
  const key = getCircuitKey(endpoint)
  const previous = circuits.get(key)
  const consecutiveFailures = (previous?.consecutiveFailures ?? 0) + 1
  const state: CircuitState = {
    consecutiveFailures,
    openedUntil: consecutiveFailures >= config.circuitFailureThreshold ? now + config.circuitCooldownMs : 0,
    lastFailureAt: now,
  }
  circuits.set(key, state)
  enforceStoreLimit(circuits)
  return state
}

export function getCircuitSnapshots(now = Date.now()): CircuitSnapshot[] {
  return Array.from(circuits.entries())
    .map(([key, state]) => {
      const snapshot: CircuitSnapshot = {
        key,
        state: state.openedUntil > now ? 'open' : state.openedUntil > 0 ? 'half_open' : 'closed',
        consecutiveFailures: state.consecutiveFailures,
        openedUntil: state.openedUntil || null,
        retryAfter: state.openedUntil > now ? retryAfterSeconds(state.openedUntil, now) : 0,
      }
      return snapshot
    })
    .sort((left, right) => right.consecutiveFailures - left.consecutiveFailures)
}

export function getGatewayRuntimeSnapshot(now = Date.now()) {
  const config = getGatewayPolicyConfig()
  return {
    policy: config,
    rateLimits: Array.from(rateWindows.entries())
      .filter(([key]) => key.startsWith('agent:') && !key.startsWith('global:'))
      .map(([key, entry]) => ({
        agentId: key.slice('agent:'.length),
        requests: entry.count,
        remaining: Math.max(0, config.agentRpm - entry.count),
        resetAt: new Date(entry.resetAt).toISOString(),
      })),
    activeAgentSlots: Array.from(concurrency.entries()).map(([key, active]) => ({
      agentId: key.replace(/^agent:/, ''),
      active,
    })),
    circuits: getCircuitSnapshots(now),
  }
}

export function resetGatewayPolicyForTests(): void {
  rateWindows.clear()
  concurrency.clear()
  circuits.clear()
  globalForGateway.__tagentGatewayLastCleanup = 0
}
