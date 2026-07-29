import { describe, expect, it } from 'vitest'
import {
  createTraceContext,
  getTraceContext,
  injectTraceHeaders,
  parseTraceparent,
  withTraceContext,
} from '@/lib/trace-context'

const TRACEPARENT = '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01'

describe('Trace Context', () => {
  it('should parse a valid traceparent header', () => {
    expect(parseTraceparent(TRACEPARENT)).toEqual({
      traceId: '4bf92f3577b34da6a3ce929d0e0e4736',
      spanId: '00f067aa0ba902b7',
      traceFlags: '01',
    })
  })

  it('should reject malformed, zero-valued, and oversized traceparent headers', () => {
    expect(parseTraceparent('00-not-a-traceparent')).toBeNull()
    expect(parseTraceparent('00-00000000000000000000000000000000-00f067aa0ba902b7-01')).toBeNull()
    expect(parseTraceparent('00-4bf92f3577b34da6a3ce929d0e0e4736-0000000000000000-01')).toBeNull()
    expect(parseTraceparent(`${TRACEPARENT}${'a'.repeat(512)}`)).toBeNull()
  })

  it('should accept a 512-character traceparent and reject the next character', () => {
    const traceparentAtLimit = `01-${'a'.repeat(32)}-${'b'.repeat(16)}-01-${'c'.repeat(456)}`

    expect(traceparentAtLimit).toHaveLength(512)
    expect(parseTraceparent(traceparentAtLimit)).toMatchObject({
      traceId: 'a'.repeat(32),
      spanId: 'b'.repeat(16),
      traceFlags: '01',
    })
    expect(parseTraceparent(`${traceparentAtLimit}d`)).toBeNull()
  })

  it('should create a child context for a valid incoming traceparent', () => {
    const context = createTraceContext(TRACEPARENT)

    expect(context.traceId).toBe('4bf92f3577b34da6a3ce929d0e0e4736')
    expect(context.parentSpanId).toBe('00f067aa0ba902b7')
    expect(context.spanId).toMatch(/^[0-9a-f]{16}$/)
    expect(context.traceFlags).toBe('01')
  })

  it('should create a new W3C-compatible context for absent or invalid headers', () => {
    const context = createTraceContext('invalid')

    expect(context.traceId).toMatch(/^[0-9a-f]{32}$/)
    expect(context.spanId).toMatch(/^[0-9a-f]{16}$/)
    expect(context.traceFlags).toBe('01')
    expect(context.parentSpanId).toBeUndefined()
  })

  it('should preserve context across asynchronous work and restore the outer scope', async () => {
    const outer = createTraceContext()

    await withTraceContext(outer, async () => {
      await Promise.resolve()
      expect(getTraceContext()).toEqual(outer)
    })

    expect(getTraceContext()).toBeUndefined()
  })

  it('should inject the current traceparent without losing existing headers', () => {
    const context = createTraceContext(TRACEPARENT)
    const headers = injectTraceHeaders(context, { authorization: 'Bearer token' })

    expect(headers.get('authorization')).toBe('Bearer token')
    expect(headers.get('traceparent')).toBe(`00-${context.traceId}-${context.spanId}-01`)
  })
})
