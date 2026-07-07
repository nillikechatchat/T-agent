import { NextResponse } from 'next/server'

/**
 * 统一 API 错误响应格式
 * 所有 API Route 应尽量使用此函数返回错误，避免不一致的 { error } 结构
 */
export function errorResponse(
  message: string,
  status: number = 500,
  code?: string
): NextResponse {
  return NextResponse.json(
    {
      success: false,
      error: message,
      code,
      timestamp: Date.now(),
    },
    { status }
  )
}

/**
 * 统一 API 成功响应格式（可选）
 */
export function successResponse<T>(data: T, status: number = 200): NextResponse {
  return NextResponse.json({ success: true, ...data }, { status })
}
