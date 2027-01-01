import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { hashPassword, revokeUserSessions } from '@/lib/auth'
import { requireSession } from '@/lib/session-guard'
import { recordAudit } from '@/lib/protocol-stack/audit-log'
import { resolveClientIp } from '@/lib/client-ip'
import { getBillingPlans, getUserPlan, setUserPlan } from '@/lib/billing'
import { readJsonBody } from '@/lib/json-body'
import { validatePasswordStrength } from '@/lib/password-policy'

export const dynamic = 'force-dynamic'

// 合法角色与状态白名单
const VALID_ROLES = new Set(['admin', 'user', 'viewer'])
const VALID_STATUS = new Set(['active', 'disabled'])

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

// GET /api/users/[id] — 获取单个用户详情（仅 admin 或本人可访问）
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params

  // 1. 验证登录
  const sessionCheck = await requireSession(req)
  if (!sessionCheck.ok) return sessionCheck.response

  // 2. 鉴权：仅 admin 或本人可访问
  if (sessionCheck.role !== 'admin' && sessionCheck.userId !== id) {
    return NextResponse.json({ error: '权限不足' }, { status: 403 })
  }

  // 3. 查询用户
  const user = await db.user.findUnique({
    where: { id },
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
  if (!user) {
    return NextResponse.json({ error: '用户不存在' }, { status: 404 })
  }
  const plan = await getUserPlan(id)
  return NextResponse.json({ user: { ...sanitizeUser(user), planId: plan?.id ?? null } })
}

// PATCH /api/users/[id] — 更新用户
// 仅 admin 可改 role/status；本人可改自己的 email/password
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params

  // 1. 验证登录
  const sessionCheck = await requireSession(req)
  if (!sessionCheck.ok) return sessionCheck.response

  const isAdmin = sessionCheck.role === 'admin'
  const isSelf = sessionCheck.userId === id

  // 2. 鉴权：仅 admin 或本人可访问
  if (!isAdmin && !isSelf) {
    return NextResponse.json({ error: '权限不足' }, { status: 403 })
  }

  // 3. 解析请求体
  const parsed = await readJsonBody<{
    email?: unknown
    password?: unknown
    role?: unknown
    status?: unknown
    planId?: unknown
  }>(req)
  if (!parsed.ok) return parsed.response
  const body = parsed.body
  const allowedFields = new Set(['email', 'password', 'role', 'status', 'planId'])
  for (const key of Object.keys(body)) {
    if (!allowedFields.has(key)) return NextResponse.json({ error: `不支持的字段: ${key}` }, { status: 400 })
  }

  // 4. 目标用户必须存在
  const target = await db.user.findUnique({ where: { id } })
  if (!target) {
    return NextResponse.json({ error: '用户不存在' }, { status: 404 })
  }

  // 5. 字段级权限校验：非 admin 试图改 role/status → 拒绝
  if (!isAdmin && (body.role !== undefined || body.status !== undefined)) {
    return NextResponse.json({ error: '仅管理员可修改角色或状态' }, { status: 403 })
  }
  if (!isAdmin && body.planId !== undefined) {
    return NextResponse.json({ error: '仅管理员可修改套餐' }, { status: 403 })
  }

  // 6. 组装更新数据
  const data: Record<string, unknown> = {}

  // 邮箱（admin 或本人可改）
  if (body.email !== undefined) {
    if (typeof body.email !== 'string') {
      return NextResponse.json({ error: '邮箱格式不正确' }, { status: 400 })
    }
    const finalEmail = (body.email || '').trim()
    if (finalEmail.length > 254) {
      return NextResponse.json({ error: '邮箱格式不正确' }, { status: 400 })
    }
    if (finalEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(finalEmail)) {
      return NextResponse.json({ error: '邮箱格式不正确' }, { status: 400 })
    }
    data.email = finalEmail
  }

  // 密码（admin 或本人可改）
  if (body.password !== undefined) {
    if (typeof body.password !== 'string') {
      return NextResponse.json({ error: '密码格式不正确' }, { status: 400 })
    }
    const strengthError = validatePasswordStrength(body.password, target.username)
    if (strengthError) {
      return NextResponse.json({ error: strengthError }, { status: 400 })
    }
    data.passwordHash = await hashPassword(body.password)
    data.lastPasswordChangeAt = new Date()
  }

  // 角色（仅 admin）
  if (body.role !== undefined) {
    if (typeof body.role !== 'string' || !VALID_ROLES.has(body.role)) {
      return NextResponse.json({ error: '角色非法，可选：admin / user / viewer' }, { status: 400 })
    }
    data.role = body.role
  }

  // 状态（仅 admin）
  if (body.status !== undefined) {
    if (typeof body.status !== 'string' || !VALID_STATUS.has(body.status)) {
      return NextResponse.json({ error: '状态非法，可选：active / disabled' }, { status: 400 })
    }
    data.status = body.status
  }

  // 套餐（仅 admin）
  if (body.planId !== undefined) {
    const plans = getBillingPlans()
    if (typeof body.planId !== 'string' || !plans.some((plan) => plan.id === body.planId)) {
      return NextResponse.json({ error: `未知套餐: ${body.planId}` }, { status: 400 })
    }
    await setUserPlan(id, body.planId)
  }

  // 7. 执行更新
  try {
    const updated = await db.user.update({
      where: { id },
      data,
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

    // 若修改了密码或禁用了账号，吊销该用户的所有 session（强制重新登录）
    // 角色变更同样要吊销：旧 session 的 role 会被缓存，继续以旧权限访问
    const roleChanged = body.role !== undefined && body.role !== target.role
    if (body.password !== undefined || body.status === 'disabled' || roleChanged) {
      await revokeUserSessions(id)
    }

    // 审计：仅记录变更了哪些字段，不记录密码明文
    await recordAudit({
      action: 'user.update',
      userId: sessionCheck.userId,
      resource: `user:${target.username}`,
      details: {
        targetUserId: id,
        changedFields: Object.keys(data).filter((k) => k !== 'passwordHash'),
        passwordChanged: body.password !== undefined,
      },
      ipAddress: resolveClientIp(req),
      userAgent: req.headers.get('user-agent') || '',
    })

    const plan = await getUserPlan(id)
    return NextResponse.json({ user: { ...sanitizeUser(updated), planId: plan?.id ?? null } })
  } catch (e) {
    console.error('[users] 更新用户失败:', e)
    return NextResponse.json({ error: '更新用户失败' }, { status: 500 })
  }
}

// DELETE /api/users/[id] — 删除用户（仅 admin，不能删自己，不能删最后一个 admin）
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params

  // 1. 验证登录
  const sessionCheck = await requireSession(req)
  if (!sessionCheck.ok) return sessionCheck.response

  // 2. 鉴权：仅 admin 可访问
  if (sessionCheck.role !== 'admin') {
    return NextResponse.json({ error: '权限不足，仅管理员可删除用户' }, { status: 403 })
  }

  // 3. 不能删除自己
  if (sessionCheck.userId === id) {
    return NextResponse.json({ error: '不能删除当前登录的管理员账号' }, { status: 400 })
  }

  // 4. 目标用户必须存在
  const target = await db.user.findUnique({ where: { id } })
  if (!target) {
    return NextResponse.json({ error: '用户不存在' }, { status: 404 })
  }

  // 5. 不能删除最后一个 admin
  if (target.role === 'admin') {
    const adminCount = await db.user.count({ where: { role: 'admin' } })
    if (adminCount <= 1) {
      return NextResponse.json({ error: '不能删除最后一个管理员账号' }, { status: 400 })
    }
  }

  // 6. 执行删除（Session 表通过 onDelete: Cascade 级联清理）
  try {
    await db.user.delete({ where: { id } })
    await recordAudit({
      action: 'user.delete',
      userId: sessionCheck.userId,
      resource: `user:${target.username}`,
      details: { targetUserId: id, username: target.username, role: target.role },
      ipAddress: resolveClientIp(req),
      userAgent: req.headers.get('user-agent') || '',
    })
    return NextResponse.json({ ok: true })
  } catch (e) {
    console.error('[users] 删除用户失败:', e)
    return NextResponse.json({ error: '删除用户失败' }, { status: 500 })
  }
}
