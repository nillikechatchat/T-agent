import { randomBytes } from 'crypto'
import { AsyncLocalStorage } from 'async_hooks'

export interface TraceContext {
  traceId: string
  spanId: string
  traceFlags: string
  parentSpanId?: string
}

const TRACEPARENT_MAX_LENGTH = 512
const TRACEPARENT_PATTERN = /^([0-9a-f]{2})-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})(?:-.*)?$/i

const traceContextStorage = new AsyncLocalStorage<TraceContext>()

function isAllZero(value: string): boolean {
  return /^0+$/.test(value)
}

function randomHex(bytes: number): string {
  const values = new Uint8Array(bytes)

  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(values)
    return Array.from(values, value => value.toString(16).padStart(2, '0')).join('')
  }

  return randomBytes(bytes).toString('hex')
}

export function parseTraceparent(value: string | null | undefined): TraceContext | null {
  if (!value || value.length > TRACEPARENT_MAX_LENGTH) return null

  const match = TRACEPARENT_PATTERN.exec(value)
  if (!match) return null

  const [, version, traceId, spanId, traceFlags] = match
  if (version.toLowerCase() === 'ff' || isAllZero(traceId) || isAllZero(spanId)) return null

  // Version 00 has exactly four fields. Later versions may append vendor fields.
  if (version.toLowerCase() === '00' && value.split('-').length !== 4) return null

  return {
    traceId: traceId.toLowerCase(),
    spanId: spanId.toLowerCase(),
    traceFlags: traceFlags.toLowerCase(),
  }
}

export function createTraceContext(traceparent?: string | null): TraceContext {
  const parent = parseTraceparent(traceparent)

  return {
    traceId: parent?.traceId ?? randomHex(16),
    spanId: randomHex(8),
    traceFlags: parent?.traceFlags ?? '01',
    ...(parent && { parentSpanId: parent.spanId }),
  }
}

export function getTraceContext(): TraceContext | undefined {
  return traceContextStorage.getStore()
}

export function withTraceContext<T>(context: TraceContext, callback: () => T): T {
  return traceContextStorage.run(context, callback)
}

export function injectTraceHeaders(context = getTraceContext(), headers: HeadersInit = {}): Headers {
  const result = new Headers(headers)
  if (context) {
    result.set('traceparent', `00-${context.traceId}-${context.spanId}-${context.traceFlags}`)
  }
  return result
}
