import { db } from '@/lib/db'
import { createTelemetryEvent, type TelemetryEvent } from '@/lib/otel-exporter'
import { logger } from '@/lib/logger'

const MAX_BATCH_SIZE = 100
const MAX_BUFFER_SIZE = 1_000
const RETRY_DELAYS_MS = [5_000, 30_000, 120_000, 600_000, 1_800_000]

export type ExportTarget = 'otlp' | 'langfuse'

export interface SamplingPolicy {
  successSampleRate: number
  latencyThresholdMs: number
  costThreshold: number
  version: number
}

export const DEFAULT_SAMPLING_POLICY: SamplingPolicy = {
  successSampleRate: 0.1,
  latencyThresholdMs: 15_000,
  costThreshold: 0,
  version: 1,
}

const globalForTelemetry = globalThis as unknown as {
  __tagentPendingTelemetryEvents?: TelemetryEvent[]
}
const pendingEvents: TelemetryEvent[] = globalForTelemetry.__tagentPendingTelemetryEvents ?? []
if (process.env.NODE_ENV !== 'production') {
  globalForTelemetry.__tagentPendingTelemetryEvents = pendingEvents
}

function isExceptional(event: TelemetryEvent): boolean {
  return event.status === 'failed' || event.status === 'timed_out'
    || event.attributes['t_agent.rejected'] === true
    || event.attributes['t_agent.approval.paused'] === true
    || Number(event.attributes['cost.usd'] || 0) > 0
}

export function shouldSampleEvent(event: TelemetryEvent, policy = DEFAULT_SAMPLING_POLICY, random = Math.random): boolean {
  return isExceptional(event) || random() < policy.successSampleRate
}

export async function getSamplingPolicy(environment = process.env.NODE_ENV || 'development'): Promise<SamplingPolicy> {
  const policy = await db.observabilityPolicy.findUnique({ where: { environment } }).catch(() => null)
  return policy ? {
    successSampleRate: policy.successSampleRate,
    latencyThresholdMs: policy.latencyThresholdMs,
    costThreshold: policy.costThreshold,
    version: policy.version,
  } : DEFAULT_SAMPLING_POLICY
}

export function toOtlpJson(events: TelemetryEvent[]) {
  return {
    resourceSpans: [{
      resource: { attributes: [{ key: 'service.name', value: { stringValue: 't-agent' } }] },
      scopeSpans: [{
        scope: { name: 't-agent.telemetry' },
        spans: events.map((event) => ({
          traceId: event.traceId,
          spanId: event.spanId,
          parentSpanId: event.parentSpanId || '',
          name: event.kind,
          startTimeUnixNano: String(event.startTime * 1_000_000),
          endTimeUnixNano: String((event.endTime || event.startTime) * 1_000_000),
          attributes: Object.entries({ ...event.resource, ...event.attributes }).map(([key, value]) => ({ key, value: { stringValue: JSON.stringify(value) } })),
          status: { code: event.status === 'failed' ? 2 : 1, message: event.error?.message || '' },
        })),
      }],
    }],
  }
}

export function toLangfuseBody(events: TelemetryEvent[]) {
  return {
    batch: events.map((event) => ({
      id: event.eventId,
      type: 'span-create',
      timestamp: new Date(event.startTime).toISOString(),
      body: {
        id: event.spanId,
        traceId: event.traceId,
        parentObservationId: event.parentSpanId,
        name: event.kind,
        startTime: new Date(event.startTime).toISOString(),
        endTime: event.endTime ? new Date(event.endTime).toISOString() : undefined,
        metadata: { ...event.resource, ...event.attributes, status: event.status },
      },
    })),
  }
}

async function enqueue(target: ExportTarget, events: TelemetryEvent[]): Promise<void> {
  if (events.length === 0) return
  await db.telemetryExportJob.create({
    data: {
      target,
      payloadJson: JSON.stringify(events),
      eventIds: JSON.stringify(events.map((event) => event.eventId)),
    },
  })
}

export async function queueTelemetryEvents(events: TelemetryEvent[], targets: ExportTarget[] = ['otlp']): Promise<void> {
  const policy = await getSamplingPolicy()
  const sampled = events.filter((event) => shouldSampleEvent(event, policy))
  for (const event of sampled) {
    if (pendingEvents.length >= MAX_BUFFER_SIZE) {
      const healthyIndex = pendingEvents.findIndex((pending) => !isExceptional(pending))
      if (healthyIndex >= 0) pendingEvents.splice(healthyIndex, 1)
      else if (!isExceptional(event)) continue
    }
    pendingEvents.push(event)
  }
  const batch = pendingEvents.splice(0, MAX_BATCH_SIZE)
  await Promise.all(targets.map((target) => enqueue(target, batch)))
}

async function sendJob(target: string, events: TelemetryEvent[]): Promise<void> {
  if (target === 'otlp') {
    const endpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT
    if (!endpoint) return
    const response = await fetch(`${endpoint.replace(/\/$/, '')}/v1/traces`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(toOtlpJson(events)),
      signal: AbortSignal.timeout(10_000),
    })
    if (!response.ok) throw new Error(`OTLP HTTP ${response.status}`)
    return
  }
  const endpoint = process.env.LANGFUSE_HOST
  if (!endpoint) return
  const response = await fetch(`${endpoint.replace(/\/$/, '')}/api/public/ingestion`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(toLangfuseBody(events)),
    signal: AbortSignal.timeout(10_000),
  })
  if (!response.ok) throw new Error(`Langfuse HTTP ${response.status}`)
}

export async function processTelemetryExportJobs(now = new Date()): Promise<{ processed: number; deadLetters: number }> {
  const jobs = await db.telemetryExportJob.findMany({
    where: { status: 'pending', nextAttemptAt: { lte: now } },
    orderBy: { createdAt: 'asc' },
    take: MAX_BATCH_SIZE,
  })
  let deadLetters = 0
  for (const job of jobs) {
    let events: TelemetryEvent[]
    try {
      const parsed = JSON.parse(job.payloadJson)
      events = Array.isArray(parsed) ? (parsed as TelemetryEvent[]) : []
    } catch (parseErr) {
      deadLetters++
      await db.telemetryExportJob.update({
        where: { id: job.id },
        data: { status: 'dead_letter', errorSummary: `Invalid payloadJson: ${(parseErr as Error).message}`.slice(0, 500) },
      }).catch(() => {})
      continue
    }
    try {
      await db.telemetryExportJob.update({ where: { id: job.id }, data: { status: 'processing' } })
      await sendJob(job.target, events)
      await db.telemetryExportJob.update({ where: { id: job.id }, data: { status: 'completed', errorSummary: '' } })
    } catch (error) {
      const attempts = job.attempts + 1
      const deadLetter = attempts >= RETRY_DELAYS_MS.length
      if (deadLetter) deadLetters++
      await db.telemetryExportJob.update({
        where: { id: job.id },
        data: {
          status: deadLetter ? 'dead_letter' : 'pending',
          attempts,
          nextAttemptAt: new Date(now.getTime() + RETRY_DELAYS_MS[Math.min(attempts - 1, RETRY_DELAYS_MS.length - 1)]),
          errorSummary: (error as Error).message.slice(0, 500),
        },
      })
    }
  }
  return { processed: jobs.length, deadLetters }
}

export function scheduleTelemetryExport(events: TelemetryEvent[], targets: ExportTarget[] = ['otlp']): void {
  void queueTelemetryEvents(events, targets)
    .then(() => processTelemetryExportJobs())
    .catch((error) => logger.warn('遥测导出队列调度失败', { error: (error as Error).message }))
}

export async function retainTelemetry(environment = process.env.NODE_ENV || 'development', now = new Date()): Promise<number> {
  const policy = await db.observabilityPolicy.findUnique({ where: { environment } }).catch(() => null)
  const retentionDays = policy?.traceRetentionDays ?? 30
  const cutoff = new Date(now.getTime() - retentionDays * 86_400_000)
  const traces = await db.observabilityTrace.findMany({
    where: { createdAt: { lt: cutoff }, status: { in: ['completed', 'failed', 'cancelled', 'timed_out'] } },
    select: { traceId: true, createdAt: true, agentId: true, status: true, totalTokens: true, totalCost: true, duration: true },
    take: 1000,
  })
  if (traces.length === 0) return 0

  const bucketAcc = new Map<string, {
    bucketDate: Date
    agentId: string
    status: string
    traceCount: number
    totalTokens: number
    totalCost: number
    durationSum: number
  }>()
  for (const trace of traces) {
    const bucketDate = new Date(trace.createdAt)
    bucketDate.setUTCHours(0, 0, 0, 0)
    const key = `${bucketDate.toISOString()}::${trace.agentId}::${trace.status}`
    const entry = bucketAcc.get(key)
    if (entry) {
      entry.traceCount += 1
      entry.totalTokens += trace.totalTokens
      entry.totalCost += trace.totalCost
      entry.durationSum += trace.duration
    } else {
      bucketAcc.set(key, {
        bucketDate,
        agentId: trace.agentId,
        status: trace.status,
        traceCount: 1,
        totalTokens: trace.totalTokens,
        totalCost: trace.totalCost,
        durationSum: trace.duration,
      })
    }
  }

  await Promise.all([
    ...Array.from(bucketAcc.values()).map((bucket) =>
      db.telemetryAggregateBucket.upsert({
        where: { bucketDate_agentId_status: { bucketDate: bucket.bucketDate, agentId: bucket.agentId, status: bucket.status } },
        create: bucket,
        update: {
          traceCount: { increment: bucket.traceCount },
          totalTokens: { increment: bucket.totalTokens },
          totalCost: { increment: bucket.totalCost },
          durationSum: { increment: bucket.durationSum },
        },
      })
    ),
    db.telemetrySpan.deleteMany({ where: { traceId: { in: traces.map((trace) => trace.traceId) } } }),
  ])
  return traces.length
}

export function createProtocolSpan(input: Parameters<typeof createTelemetryEvent>[0]): TelemetryEvent {
  return createTelemetryEvent(input)
}

export const telemetryQueueLimits = { MAX_BATCH_SIZE, MAX_BUFFER_SIZE, RETRY_DELAYS_MS }
