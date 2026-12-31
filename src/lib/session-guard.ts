// ====================================================
// Session 验证工具（Node.js Runtime 专用）
// 用于 API 路由中验证 session 真实性（middleware 只做 cookie 存在性检查）
// ====================================================

import { NextRequest, NextResponse } from 'next/server'
import { getSession } from '@/lib/auth'
import { isReadOnlyViolation, READ_ONLY_MESSAGE } from '@/lib/rbac'

// 从请求中提取并验证 session，返回 { ok, userId, username, role } 或 401 响应
// 顺带执行只读角色（viewer）拦截：写请求一律 403，只读账号不能发起任何业务写操作。
export async function requireSession(req: NextRequest):
  Promise<
    | { ok: true; userId: string; username: string; role: string }
    | { ok: false; response: NextResponse }
  > {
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
  const token = req.cookies.get('t-agent-session')?.value
  return await getSession(token)
}
