// ====================================================
// 用户用量配额（日 token 上限 / 日费用上限）
//
// 面向商业化部署：管理员可通过环境变量为所有非管理员用户设置
// 每日 token 与费用上限；管理员账号不受限（便于运维与计费核对）。
//
//   USAGE_DAILY_TOKEN_LIMIT   每日 token 上限（默认 0 = 不限制）
//   USAGE_DAILY_COST_LIMIT    每日费用上限，单位元（默认 0 = 不限制）
//   USAGE_QUOTA_TZ_OFFSET_MIN 配额日界时区偏移，分钟（默认 480 = UTC+8）
//
// 数据来源：AgentRun（inputTokens / outputTokens / cost / createdAt），
// 按 Agent.createdBy 归属到用户；无归属的运行不计入个人配额。
// ====================================================

import { db } from '@/lib/db'
import { getUserPlan, resolveQuotaConfigForPlan } from '@/lib/billing'

export interface UsageQuotaConfig {
  dailyTokenLimit: number
  dailyCostLimit: number
  tzOffsetMinutes: number
}

export interface UsageQuotaStatus {
  enabled: boolean
  unlimited: boolean
  tokensUsed: number
  tokensLimit: number
  costUsed: number
  costLimit: number
  resetAt: string
  planId?: string | null
  planName?: string | null
  monthlyTokensUsed?: number
  monthlyTokenLimit?: number
}

export type UsageQuotaCheck =
  | { ok: true; status: UsageQuotaStatus }
  | { ok: false; status: UsageQuotaStatus; message: string }

export interface QuotaWarning {
  id: string
  severity: 'warning' | 'error'
  title: string
  desc: string
  ratio: number
}

const QUOTA_WARN_RATIO = 0.8

function quotaWarning(
  id: string,
  used: number,
  limit: number,
  title: string,
  unit: string,
  resetAt?: string
): QuotaWarning | null {
  if (limit <= 0) return null
  const ratio = used / limit
  if (ratio < QUOTA_WARN_RATIO) return null
  const percent = Math.min(100, Math.round(ratio * 100))
  return {
    id,
    severity: ratio >= 1 ? 'error' : 'warning',
    title,
    desc: `已用 ${used.toLocaleString()} / ${limit.toLocaleString()}${unit}（${percent}%）${resetAt ? `，${new Date(resetAt).toLocaleString()} 重置` : ''}`,
    ratio,
  }
}

/** 将配额状态转换为通知中心可用的预警（80% 提醒，100% 告警） */
export function buildQuotaWarnings(status: UsageQuotaStatus): QuotaWarning[] {
  if (!status.enabled || status.unlimited) return []
  const dayKey = status.resetAt.slice(0, 10)
  const warnings = [
    quotaWarning(`quota:day-token:${dayKey}`, status.tokensUsed, status.tokensLimit, '今日 token 用量接近上限', ' token', status.resetAt),
    quotaWarning(`quota:day-cost:${dayKey}`, status.costUsed, status.costLimit, '今日费用接近上限', ' 元', status.resetAt),
    quotaWarning(`quota:month-token:${dayKey.slice(0, 7)}`, status.monthlyTokensUsed ?? 0, status.monthlyTokenLimit ?? 0, '本月 token 用量接近上限', ' token'),
  ].filter((item): item is QuotaWarning => item !== null)
  return warnings.sort((left, right) => right.ratio - left.ratio)
}

function readPositiveNumber(raw: string | undefined, fallback: number): number {
  const parsed = Number(raw)
  if (!Number.isFinite(parsed) || parsed < 0) return fallback
  return parsed
}

export function getUsageQuotaConfig(env: NodeJS.ProcessEnv = process.env): UsageQuotaConfig {
  return {
    dailyTokenLimit: readPositiveNumber(env.USAGE_DAILY_TOKEN_LIMIT, 0),
    dailyCostLimit: readPositiveNumber(env.USAGE_DAILY_COST_LIMIT, 0),
    tzOffsetMinutes: readPositiveNumber(env.USAGE_QUOTA_TZ_OFFSET_MIN, 480),
  }
}

/**
 * 计算当前配额日的起止时间（配额日按 tzOffsetMinutes 对齐）。
 */
export function getQuotaWindow(
  now: Date = new Date(),
  tzOffsetMinutes: number = 480
): { start: Date; end: Date } {
  const offsetMs = tzOffsetMinutes * 60_000
  const local = new Date(now.getTime() + offsetMs)
  const startLocal = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate())
  const start = new Date(startLocal - offsetMs)
  return { start, end: new Date(start.getTime() + 24 * 60 * 60 * 1000) }
}

function emptyStatus(config: UsageQuotaConfig, unlimited: boolean, resetAt: Date): UsageQuotaStatus {
  return {
    enabled: config.dailyTokenLimit > 0 || config.dailyCostLimit > 0,
    unlimited,
    tokensUsed: 0,
    tokensLimit: config.dailyTokenLimit,
    costUsed: 0,
    costLimit: config.dailyCostLimit,
    resetAt: resetAt.toISOString(),
  }
}

function monthWindow(now: Date, tzOffsetMinutes: number): { start: Date; end: Date } {
  const offsetMs = tzOffsetMinutes * 60_000
  const local = new Date(now.getTime() + offsetMs)
  const startLocal = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1)
  const start = new Date(startLocal - offsetMs)
  const nextMonthLocal = Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + 1, 1)
  return { start, end: new Date(nextMonthLocal - offsetMs) }
}

/**
 * 查询用户当日用量并判断是否超限。
 * 未配置任何上限时直接返回 enabled=false，不产生数据库查询。
 */
export async function checkUsageQuota(
  userId: string,
  role: string,
  now: Date = new Date(),
  env: NodeJS.ProcessEnv = process.env
): Promise<UsageQuotaCheck> {
  const plan = await getUserPlan(userId, env).catch(() => null)
  const config = resolveQuotaConfigForPlan(plan, env)
  const { start, end } = getQuotaWindow(now, config.tzOffsetMinutes)

  const monthlyLimit = plan?.monthlyTokenLimit ?? 0
  if (config.dailyTokenLimit <= 0 && config.dailyCostLimit <= 0 && monthlyLimit <= 0) {
    return {
      ok: true,
      status: {
        ...emptyStatus(config, true, end),
        planId: plan?.id ?? null,
        planName: plan?.name ?? null,
        monthlyTokenLimit: monthlyLimit,
      },
    }
  }
  if (role === 'admin') {
    return {
      ok: true,
      status: {
        ...emptyStatus(config, true, end),
        planId: plan?.id ?? null,
        planName: plan?.name ?? null,
        monthlyTokenLimit: monthlyLimit,
      },
    }
  }

  const agg = await db.agentRun.aggregate({
    where: {
      createdAt: { gte: start, lt: end },
      agent: { createdBy: userId },
    },
    _sum: { inputTokens: true, outputTokens: true, cost: true },
  })
  const tokensUsed = (agg._sum?.inputTokens ?? 0) + (agg._sum?.outputTokens ?? 0)
  const costUsed = agg._sum?.cost ?? 0

  let monthlyTokensUsed: number | undefined
  if (monthlyLimit > 0) {
    const { start: monthStart, end: monthEnd } = monthWindow(now, config.tzOffsetMinutes)
    const monthAgg = await db.agentRun.aggregate({
      where: {
        createdAt: { gte: monthStart, lt: monthEnd },
        agent: { createdBy: userId },
      },
      _sum: { inputTokens: true, outputTokens: true },
    })
    monthlyTokensUsed = (monthAgg._sum?.inputTokens ?? 0) + (monthAgg._sum?.outputTokens ?? 0)
  }

  const status: UsageQuotaStatus = {
    enabled: true,
    unlimited: false,
    tokensUsed,
    tokensLimit: config.dailyTokenLimit,
    costUsed,
    costLimit: config.dailyCostLimit,
    resetAt: end.toISOString(),
    planId: plan?.id ?? null,
    planName: plan?.name ?? null,
    monthlyTokensUsed,
    monthlyTokenLimit: monthlyLimit,
  }

  if (monthlyLimit > 0 && (monthlyTokensUsed ?? 0) >= monthlyLimit) {
    return {
      ok: false,
      status,
      message: `本月 token 用量已达上限（${monthlyTokensUsed}/${monthlyLimit}）`,
    }
  }
  if (config.dailyTokenLimit > 0 && tokensUsed >= config.dailyTokenLimit) {
    return {
      ok: false,
      status,
      message: `今日 token 用量已达上限（${tokensUsed}/${config.dailyTokenLimit}），将在 ${end.toISOString()} 重置`,
    }
  }
  if (config.dailyCostLimit > 0 && costUsed >= config.dailyCostLimit) {
    return {
      ok: false,
      status,
      message: `今日费用已达上限（¥${costUsed.toFixed(4)}/¥${config.dailyCostLimit}），将在 ${end.toISOString()} 重置`,
    }
  }
  return { ok: true, status }
}

/**
 * 后台任务/循环没有请求会话，按任务归属用户解析角色后再检查配额。
 * 无归属用户（系统任务）返回 null，由调用方按系统任务处理。
 */
export async function checkUsageQuotaForUser(
  userId?: string | null,
  now: Date = new Date(),
  env: NodeJS.ProcessEnv = process.env
): Promise<UsageQuotaCheck | null> {
  if (!userId) return null
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true },
  })
  if (!user) return null
  return checkUsageQuota(user.id, user.role, now, env)
}
