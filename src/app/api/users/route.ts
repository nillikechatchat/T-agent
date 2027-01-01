import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { hashPassword } from '@/lib/auth'
import { requireSession } from '@/lib/session-guard'
import { recordAudit } from '@/lib/protocol-stack/audit-log'
import { resolveClientIp } from '@/lib/client-ip'

export const dynamic = 'force-dynamic'

// 合法角色与状态白名单
const VALID_ROLES = new Set(['admin', 'user', 'viewer'])

// 用户脱敏：剔除密码 hash / OTP secret / 恢复码 / Matrix token 等敏感字段
function sanitizeUser(u: {
  id: string
  username: string
  email: string
  otpEnabled: boolean
  otpEnabledAt: Date | null
  lastPasswordChangeAt: Date | null
  lastLoginAt: Date | null
  matrixUserId: string
  matrixHomeserver: string
  role: string
  status: string
  createdAt: Date
  updatedAt: Date
}) {
  return {
    id: u.id,
    username: u.username,
    email: u.email,
    otpEnabled: u.otpEnabled,
    otpEnabledAt: u.otpEnabledAt,
    lastPasswordChangeAt: u.lastPasswordChangeAt,
    lastLoginAt: u.lastLoginAt,
    matrixUserId: u.matrixUserId,
    matrixHomeserver: u.matrixHomeserver,
    role: u.role,
    status: u.status,
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
  }
}

// 密码强度校验：≥8 位，含字母+数字，不允许与用户名相同
function validatePasswordStrength(password: string, username: string): string | null {
  if (!password || password.length < 8) {
    return '密码至少 8 位'
  }
  if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
    return '密码必须同时包含字母和数字'
  }
  if (password === username) {
    return '密码不能与用户名相同'
  }
  return null
}

// GET /api/users — 列出所有用户（仅 admin 可访问，返回脱敏信息）
export async function GET(req: NextRequest) {
  // 1. 验证登录
  const sessionCheck = await requireSession(req)
  if (!sessionCheck.ok) return sessionCheck.response

  // 2. 鉴权：仅 admin 可访问
  if (sessionCheck.role !== 'admin') {
    return NextResponse.json({ error: '权限不足，仅管理员可访问' }, { status: 403 })
  }

  // 3. 查询全部用户（按创建时间升序）
  const users = await db.user.findMany({
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      username: true,
      email: true,
      otpEnabled: true,
      otpEnabledAt: true,
      lastPasswordChangeAt: true,
      lastLoginAt: true,
      matrixUserId: true,
      matrixHomeserver: true,
      role: true,
      status: true,
      createdAt: true,
      updatedAt: true,
    },
  })

  return NextResponse.json({ users: users.map(sanitizeUser) })
}

// POST /api/users — 创建新用户（仅 admin 可访问）
// 请求体：{ username, password, email?, role? }
export async function POST(req: NextRequest) {
  // 1. 验证登录
  const sessionCheck = await requireSession(req)
  if (!sessionCheck.ok) return sessionCheck.response

  // 2. 鉴权：仅 admin 可访问
  if (sessionCheck.role !== 'admin') {
    return NextResponse.json({ error: '权限不足，仅管理员可访问' }, { status: 403 })
  }

  // 3. 解析请求体
  let body: { username?: string; password?: string; email?: string; role?: string }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: '请求体格式错误' }, { status: 400 })
  }
  const { username, password, email, role } = body

  // 4. 参数校验
  if (!username || typeof username !== 'string' || !username.trim()) {
    return NextResponse.json({ error: '用户名必填' }, { status: 400 })
  }
  if (!password || typeof password !== 'string') {
    return NextResponse.json({ error: '密码必填' }, { status: 400 })
  }
  const trimmedUsername = username.trim()
  if (trimmedUsername.length < 2 || trimmedUsername.length > 32) {
    return NextResponse.json({ error: '用户名长度需在 2-32 之间' }, { status: 400 })
  }
  const strengthError = validatePasswordStrength(password, trimmedUsername)
  if (strengthError) {
    return NextResponse.json({ error: strengthError }, { status: 400 })
  }
  if (email !== undefined && typeof email !== 'string') {
    return NextResponse.json({ error: '邮箱格式不正确' }, { status: 400 })
  }
  if (role !== undefined && typeof role !== 'string') {
    return NextResponse.json({ error: '角色非法，可选：admin / user / viewer' }, { status: 400 })
  }
  const finalRole = role || 'user'
  if (!VALID_ROLES.has(finalRole)) {
    return NextResponse.json({ error: '角色非法，可选：admin / user / viewer' }, { status: 400 })
  }
  // 邮箱格式校验（可选字段）
  const finalEmail = (email || '').trim()
  if (finalEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(finalEmail)) {
    return NextResponse.json({ error: '邮箱格式不正确' }, { status: 400 })
  }

  // 5. 用户名唯一性检查
  const existing = await db.user.findUnique({ where: { username: trimmedUsername } })
  if (existing) {
    return NextResponse.json({ error: '用户名已存在' }, { status: 409 })
  }

  // 6. 创建用户（密码哈希存储）
  try {
    const passwordHash = await hashPassword(password)
    const user = await db.user.create({
      data: {
        username: trimmedUsername,
        passwordHash,
        email: finalEmail,
        role: finalRole,
        status: 'active',
      },
      select: {
        id: true,
        username: true,
        email: true,
        otpEnabled: true,
        otpEnabledAt: true,
        lastPasswordChangeAt: true,
        lastLoginAt: true,
        matrixUserId: true,
        matrixHomeserver: true,
        role: true,
        status: true,
        createdAt: true,
        updatedAt: true,
      },
    })
    await recordAudit({
      action: 'user.create',
      userId: sessionCheck.userId,
      resource: `user:${user.username}`,
      details: { username: user.username, role: user.role },
      ipAddress: resolveClientIp(req),
      userAgent: req.headers.get('user-agent') || '',
    })
    return NextResponse.json({ user: sanitizeUser(user) }, { status: 201 })
  } catch (e) {
    console.error('[users] 创建用户失败:', e)
    return NextResponse.json({ error: '创建用户失败' }, { status: 500 })
  }
}
