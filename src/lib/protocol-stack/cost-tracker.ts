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
  const totalCalls = logs.length
  const totalInputTokens = logs.reduce((sum, l) => sum + l.inputTokens, 0)
  const totalOutputTokens = logs.reduce((sum, l) => sum + l.outputTokens, 0)
  const totalCostUsd = logs.reduce((sum, l) => sum + l.costUsd, 0)
  const failedCalls = logs.filter((l) => !l.success).length
  const byTaskType = Object.fromEntries(
    [...new Set(logs.map((l) => l.taskType))].map((taskType) => {
      const taskLogs = logs.filter((l) => l.taskType === taskType)
      return [taskType, {
        calls: taskLogs.length,
        inputTokens: taskLogs.reduce((sum, l) => sum + l.inputTokens, 0),
        outputTokens: taskLogs.reduce((sum, l) => sum + l.outputTokens, 0),
        costUsd: taskLogs.reduce((sum, l) => sum + l.costUsd, 0),
      }]
    })
  )
  return { totalCalls, totalInputTokens, totalOutputTokens, totalCostUsd, failedCalls, byTaskType }
}

export async function getGlobalCostSummary(days = 30) {
  const since = new Date(Date.now() - days * 86_400_000)
  const logs = await db.modelCallLog.findMany({
    where: { createdAt: { gte: since } },
    select: { agentId: true, inputTokens: true, outputTokens: true, costUsd: true, success: true },
  })
  const byAgent = Object.fromEntries(
    [...new Set(logs.map((l) => l.agentId).filter(Boolean))].map((agentId) => {
      const agentLogs = logs.filter((l) => l.agentId === agentId)
      return [agentId, {
        calls: agentLogs.length,
        costUsd: agentLogs.reduce((sum, l) => sum + l.costUsd, 0),
      }]
    })
  )
  return {
    totalCalls: logs.length,
    totalCostUsd: logs.reduce((sum, l) => sum + l.costUsd, 0),
    byAgent,
  }
}
