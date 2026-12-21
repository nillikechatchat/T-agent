import { db } from '@/lib/db'
import { logger } from '@/lib/logger'
import {
  normalizeMemoryEvidence,
  parseMemoryEvidence,
  sumMemoryFeedbackCredits,
  type MemoryEvidence,
} from '@/lib/memory-learning'
import { recordCorrection } from '@/lib/harness-evolution/memory-manager'
import { redactText, type TraceFeedback } from '@/lib/harness-evolution/types'

export interface LearnFromTraceFeedbackOptions {
  agentId: string
  traceId: string
  feedback: TraceFeedback
  evidence: unknown
  correctionText?: string | null
  rememberCorrection?: boolean
}

export interface LearnFromTraceFeedbackResult {
  applied: boolean
  memoryCount: number
  correctionSaved: boolean
}

export async function learnFromTraceFeedback(
  options: LearnFromTraceFeedbackOptions
): Promise<LearnFromTraceFeedbackResult> {
  const parsedEvidence = parseMemoryEvidence(options.evidence)
  const existing = await db.memoryFeedback.findMany({
    where: { agentId: options.agentId, traceId: options.traceId },
    select: { memoryId: true },
  })
  const candidateIds = [...new Set([
    ...parsedEvidence.map((item) => item.memoryId),
    ...existing.map((item) => item.memoryId),
  ])]

  const ownedMemories = candidateIds.length > 0
    ? await db.memory.findMany({
        where: { agentId: options.agentId, id: { in: candidateIds } },
        select: { id: true },
      })
    : []
  const ownedIds = new Set(ownedMemories.map((memory) => memory.id))
  const evidence = normalizeMemoryEvidence(
    parsedEvidence.filter((item) => ownedIds.has(item.memoryId))
  )
  const affectedIds = [...new Set([
    ...existing.map((item) => item.memoryId),
    ...evidence.map((item) => item.memoryId),
  ])].filter((memoryId) => ownedIds.has(memoryId))
  const now = new Date()

  await db.$transaction(async (tx) => {
    if (evidence.length > 0) {
      await tx.memoryFeedback.deleteMany({
        where: {
          agentId: options.agentId,
          traceId: options.traceId,
          memoryId: { notIn: evidence.map((item) => item.memoryId) },
        },
      })
      for (const item of evidence) {
        await tx.memoryFeedback.upsert({
          where: {
            traceId_memoryId: {
              traceId: options.traceId,
              memoryId: item.memoryId,
            },
          },
          create: {
            agentId: options.agentId,
            traceId: options.traceId,
            memoryId: item.memoryId,
            feedback: options.feedback,
            weight: item.weight,
          },
          update: {
            feedback: options.feedback,
            weight: item.weight,
          },
        })
      }
    } else {
      await tx.memoryFeedback.deleteMany({
        where: { agentId: options.agentId, traceId: options.traceId },
      })
    }

    for (const memoryId of affectedIds) {
      const rows = await tx.memoryFeedback.findMany({
        where: { agentId: options.agentId, memoryId },
        select: { feedback: true, weight: true },
      })
      const credits = sumMemoryFeedbackCredits(rows)
      await tx.memory.updateMany({
        where: { id: memoryId, agentId: options.agentId },
        data: { ...credits, lastFeedbackAt: now },
      })
    }
  })

  let correctionSaved = false
  const correction = options.correctionText?.trim() || ''
  if (
    options.feedback === 'corrected' &&
    options.rememberCorrection !== false &&
    correction.length >= 4
  ) {
    try {
      const redacted = redactText(correction).value.slice(0, 1000)
      if (redacted.trim().length >= 4) {
        await recordCorrection(options.agentId, redacted, options.traceId)
        correctionSaved = true
      }
    } catch (error) {
      logger.warn('纠正偏好沉淀失败', {
        agentId: options.agentId,
        traceId: options.traceId,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  return { applied: true, memoryCount: evidence.length, correctionSaved }
}

export function evidenceToJson(evidence: MemoryEvidence[] | undefined): string {
  return JSON.stringify(normalizeMemoryEvidence(evidence || []))
}

export function logMemoryLearningFailure(agentId: string, traceId: string, error: unknown): void {
  logger.warn('反馈记忆学习失败', {
    agentId,
    traceId,
    error: error instanceof Error ? error.message : String(error),
  })
}
