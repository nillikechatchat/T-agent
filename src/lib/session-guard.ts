// ====================================================
// Session 验证工具（Node.js Runtime 专用）
// 用于 API 路由中验证 session 真实性（middleware 只做 cookie 存在性检查）
// ====================================================

import { NextRequest, NextResponse } from 'next/server'
import { getSession } from '@/lib/auth'
import { isReadOnlyViolation, READ_ONLY_MESSAGE } from '@/lib/rbac'
import { verifyApiToken } from '@/lib/api-tokens'

function getBearerToken(req: NextRequest): string | null {
  const header = req.headers.get('authorization')
  if (!header) return null
  const match = /^Bearer\s+(.+)$/i.exec(header.trim())
  return match ? match[1].trim() : null
}

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

// 从请求中提取并验证 session，返回 { ok, userId, username, role } 或 401 响应
// 顺带执行只读角色（viewer）拦截：写请求一律 403，只读账号不能发起任何业务写操作。
export async function requireSession(req: NextRequest):
  Promise<
    | { ok: true; userId: string; username: string; role: string }
    | { ok: false; response: NextResponse }
  > {
  // 携带 Authorization: Bearer 时只按 API Token 鉴权，绝不回落到 cookie，
  // 避免「伪造 Bearer 头绕过 CSRF、却仍用 cookie 登录」的绕过路径。
  const bearer = getBearerToken(req)
  if (bearer) {
    const verified = await verifyApiToken(bearer)
    if (!verified) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: 'API Token 无效或已过期', code: 'UNAUTHORIZED' },
          { status: 401 }
        ),
      }
    }
    if (WRITE_METHODS.has(req.method.toUpperCase()) && !verified.scopes.includes('write')) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: '该 API Token 仅具有只读权限', code: 'TOKEN_READ_ONLY' },
          { status: 403 }
        ),
      }
    }
    if (isReadOnlyViolation(verified.role, req.method, req.nextUrl.pathname)) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: READ_ONLY_MESSAGE, code: 'READ_ONLY' },
          { status: 403 }
        ),
      }
    }
    return {
      ok: true,
      userId: verified.userId,
      username: verified.username,
      role: verified.role,
    }
  }

  const token = req.cookies.get('t-agent-session')?.value
  const session = await getSession(token)
  if (!session) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: '未登录或会话已过期', code: 'UNAUTHORIZED' },
        { status: 401 }
      ),
    }
  }

  // 只读角色拦截：viewer 仅能读取，账号自助类写操作（改密码 / OTP / 登出）除外
  if (isReadOnlyViolation(session.role, req.method, req.nextUrl.pathname)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: READ_ONLY_MESSAGE, code: 'READ_ONLY' },
        { status: 403 }
      ),
    }
  }

  return { ok: true, userId: session.userId, username: session.username, role: session.role }
}

// 仅校验是否登录（不返回 401，返回 boolean + session 信息）
export async function trySession(req: NextRequest) {
  const bearer = getBearerToken(req)
  if (bearer) {
    const verified = await verifyApiToken(bearer)
    if (!verified) return null
    const now = Date.now()
    return {
      userId: verified.userId,
      username: verified.username,
      role: verified.role,
      createdAt: now,
      expiresAt: now + 60_000,
    }
  }
  const token = req.cookies.get('t-agent-session')?.value
  return await getSession(token)
}
