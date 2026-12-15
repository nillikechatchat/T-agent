import { db } from '@/lib/db'
import type { TaskType, ModelCallResult } from '@/lib/protocol-stack/types'

export async function recordModelCall(agentId: string, result: ModelCallResult) {
  return db.modelCallLog.create({
    data: {
      agentId,
      providerId: result.providerId,
      modelName: result.modelName,
      taskType: result.taskType,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      costUsd: result.costUsd,
      latencyMs: result.latencyMs,
      success: result.success,
      errorMessage: result.errorMessage || '',
    },
  })
}

export async function getCostSummary(agentId: string, days = 30) {
  const since = new Date(Date.now() - days * 86_400_000)
  const logs = await db.modelCallLog.findMany({
    where: { agentId, createdAt: { gte: since } },
    select: { inputTokens: true, outputTokens: true, costUsd: true, success: true, taskType: true },
  })
  let totalInputTokens = 0
  let totalOutputTokens = 0
  let totalCostUsd = 0
  let failedCalls = 0
  const byTaskType: Record<string, { calls: number; inputTokens: number; outputTokens: number; costUsd: number }> = {}

  for (const log of logs) {
    totalInputTokens += log.inputTokens
    totalOutputTokens += log.outputTokens
    totalCostUsd += log.costUsd
    if (!log.success) failedCalls++

    const entry = byTaskType[log.taskType]
    if (entry) {
      entry.calls++
      entry.inputTokens += log.inputTokens
      entry.outputTokens += log.outputTokens
      entry.costUsd += log.costUsd
    } else {
      byTaskType[log.taskType] = {
        calls: 1,
        inputTokens: log.inputTokens,
        outputTokens: log.outputTokens,
        costUsd: log.costUsd,
      }
    }
  }

  return { totalCalls: logs.length, totalInputTokens, totalOutputTokens, totalCostUsd, failedCalls, byTaskType }
}

export async function getGlobalCostSummary(days = 30) {
  const since = new Date(Date.now() - days * 86_400_000)
  const logs = await db.modelCallLog.findMany({
    where: { createdAt: { gte: since } },
    select: { agentId: true, inputTokens: true, outputTokens: true, costUsd: true, success: true },
  })
  let totalCostUsd = 0
  const byAgent: Record<string, { calls: number; costUsd: number }> = {}

  for (const log of logs) {
    totalCostUsd += log.costUsd
    if (!log.agentId) continue
    const entry = byAgent[log.agentId]
    if (entry) {
      entry.calls++
      entry.costUsd += log.costUsd
    } else {
      byAgent[log.agentId] = { calls: 1, costUsd: log.costUsd }
    }
  }

  return {
    totalCalls: logs.length,
    totalCostUsd,
    byAgent,
  }
}
