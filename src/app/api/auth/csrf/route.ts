import { NextRequest, NextResponse } from 'next/server'
import { generateCsrfToken, setCsrfCookie } from '@/lib/csrf'
import { requireSession } from '@/lib/session-guard'

export const dynamic = 'force-dynamic'

// 获取/刷新 CSRF token（需登录）
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const token = generateCsrfToken()
  const res = NextResponse.json({ token })
  setCsrfCookie(res, token, req)
  return res
}
