import type { NextRequest, NextResponse } from 'next/server'
import { recordHttpRequest } from '@/lib/metrics'

const START_HEADER = 'x-tagent-request-start'

export function withApiMetrics<T extends NextResponse>(req: NextRequest, response: T): T {
  const startedAt = Number(req.headers.get(START_HEADER))
  recordHttpRequest({
    route: req.nextUrl.pathname,
    statusCode: response.status,
    durationMs: Number.isFinite(startedAt) && startedAt > 0 ? Date.now() - startedAt : 0,
  })
  return response
}
