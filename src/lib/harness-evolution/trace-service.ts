import { db } from '@/lib/db'
import { redactText, type ExecutionTraceData, type ToolCallRecord, type TraceFeedback, type TraceCategory } from '@/lib/harness-evolution/types'
import { normalizeMemoryEvidence } from '@/lib/memory-learning'

const MAX_TRACE_LENGTH = 4000

export function summarizeSteps(steps: string[], maxLength: number): string[] {
  if (steps.length <= maxLength) return steps
  const slotsForSteps = maxLength - 1
  const keepStart = Math.ceil(slotsForSteps / 2)
  const keepEnd = Math.floor(slotsForSteps / 2)
  return [...steps.slice(0, keepStart), `[...${steps.length - slotsForSteps} steps omitted]`, ...steps.slice(-keepEnd)]
}

export async function createExecutionTrace(data: ExecutionTraceData) {
  const inputRedacted = redactText(data.userInput)
  const replyRedacted = redactText(data.finalReply)
  const stepsJson = JSON.stringify(summarizeSteps(data.reasoningSteps, 20))
  const callsJson = JSON.stringify(data.toolCalls.map((c) => ({
    ...c,
    arguments: redactText(JSON.stringify(c.arguments)).value,
    result: redactText(c.result).value,
  })))
  const needsRedaction = inputRedacted.redacted || replyRedacted.redacted || data.toolCalls.some((c) => redactText(JSON.stringify(c.arguments)).redacted || redactText(c.result).redacted)
  return db.executionTrace.create({
    data: {
      agentId: data.agentId,
      conversationId: data.conversationId,
      userInput: inputRedacted.value.slice(0, MAX_TRACE_LENGTH),
      reasoningSteps: stepsJson,
      toolCalls: callsJson,
      finalReply: replyRedacted.value.slice(0, MAX_TRACE_LENGTH),
      feedback: data.feedback || null,
      correctionText: data.correctionText ? redactText(data.correctionText).value.slice(0, MAX_TRACE_LENGTH) : null,
      retrievalEvidence: JSON.stringify(normalizeMemoryEvidence(data.retrievalEvidence || [])),
      category: data.category || 'general',
      redactionStatus: needsRedaction ? 'redacted' : 'clean',
    },
  })
}

export async function annotateTraceFeedback(traceId: string, agentId: string, feedback: TraceFeedback, correctionText?: string) {
  const trace = await db.executionTrace.findFirst({ where: { id: traceId, agentId } })
  if (!trace) return null
  const correction = correctionText ? redactText(correctionText) : null
  return db.executionTrace.update({
    where: { id: traceId },
    data: {
      feedback,
      correctionText: correction ? correction.value.slice(0, MAX_TRACE_LENGTH) : trace.correctionText,
      redactionStatus: correction?.redacted ? 'redacted' : trace.redactionStatus,
    },
  })
}

export async function getTraceSummaries(agentId: string, category?: TraceCategory, limit = 20) {
  return db.executionTrace.findMany({
    where: { agentId, ...(category ? { category } : {}) },
    orderBy: { createdAt: 'desc' },
    take: limit,
    select: { id: true, category: true, feedback: true, createdAt: true, conversationId: true },
  })
}
