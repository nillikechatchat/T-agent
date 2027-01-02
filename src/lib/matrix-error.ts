// ====================================================
// Matrix Bridge 客户端错误响应（服务端已由 matrix-proxy 记日志）
// ====================================================

import { NextResponse } from 'next/server'

type MatrixBridgeError = Error & { errcode?: string; status?: number }

export function matrixErrorResponse(
  error: unknown,
  fallback: string,
  fallbackStatus = 500
) {
  const err = error as MatrixBridgeError
  const status = typeof err.status === 'number' && err.status >= 400 && err.status < 600
    ? err.status
    : fallbackStatus
  const errcode = typeof err.errcode === 'string' && err.errcode.length <= 64
    ? err.errcode
    : undefined
  return NextResponse.json(
    { error: fallback, errcode },
    { status }
  )
}
