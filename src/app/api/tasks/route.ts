import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { calculateNextRun, executeScheduledTask, initScheduler, validateCronExpression } from '@/lib/scheduler'
import { enforceUsageQuota } from '@/lib/quota-response'
import { parsePagination, buildPaginatedResponse } from '@/lib/pagination'
import { requireSession } from '@/lib/session-guard'
import { requireAgentAccess } from '@/lib/agent-access'
import { readJsonBody } from '@/lib/json-body'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  // 鉴权
  const session = await requireSession(req)
  if (!session.ok) return session.response

  // 幂等初始化调度器（服务端运行，多次调用安全）
  try { initScheduler() } catch {}

  const agentId = req.nextUrl.searchParams.get('agentId')
  const status = req.nextUrl.searchParams.get('status')

  if (agentId && !await requireAgentAccess(agentId, session)) {
    return NextResponse.json({ error: '智能体不存在或无权访问' }, { status: 404 })
  }

  // admin 可见所有，普通用户只能看自己的 + 系统默认的（createdBy 为空字符串）
  const createdByFilter = session.role === 'admin'
    ? {}
    : { OR: [{ createdBy: session.userId }, { createdBy: '' }] }

  // 检查是否请求分页（有 page 参数时启用分页）
  const hasPagination = req.nextUrl.searchParams.has('page') || req.nextUrl.searchParams.has('p')

  if (hasPagination) {
    const pagination = parsePagination(req)
    const where = {
      ...(agentId ? { agentId } : {}),
      ...(status ? { status } : {}),
      ...createdByFilter,
    }
    const [tasks, total] = await Promise.all([
      db.task.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        include: { agent: true },
        skip: pagination.skip,
        take: pagination.take,
      }),
      db.task.count({ where }),
    ])
    return NextResponse.json(buildPaginatedResponse(tasks, total, pagination))
  }

  // 兼容旧接口（无分页）
  const tasks = await db.task.findMany({
    where: {
      ...(agentId ? { agentId } : {}),
      ...(status ? { status } : {}),
      ...createdByFilter,
    },
    orderBy: { createdAt: 'desc' },
    include: { agent: true },
    take: 100,
  })
  return NextResponse.json({ tasks })
}

export async function POST(req: NextRequest) {
  // 鉴权
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const parsed = await readJsonBody<any>(req)
  if (!parsed.ok) return parsed.response
  const body = parsed.body
  const { agentId, title, description, priority, dueDate } = body
  if (typeof agentId !== 'string' || !agentId || typeof title !== 'string' || !title.trim() || title.length > 200) {
    return NextResponse.json({ error: 'agentId 和 title（不超过 200 字）必填' }, { status: 400 })
  }
  if (description !== undefined && (typeof description !== 'string' || description.length > 4000)) {
    return NextResponse.json({ error: 'description 必须是长度不超过 4000 的字符串' }, { status: 400 })
  }
  if (priority !== undefined && !['low', 'medium', 'high', 'urgent'].includes(priority)) {
    return NextResponse.json({ error: 'priority 不合法' }, { status: 400 })
  }
  let parsedDueDate: Date | null = null
  if (dueDate !== undefined && dueDate !== null && dueDate !== '') {
    if (typeof dueDate !== 'string' || !Number.isFinite(Date.parse(dueDate))) {
      return NextResponse.json({ error: 'dueDate 不是有效日期' }, { status: 400 })
    }
    parsedDueDate = new Date(dueDate)
  }
  if (!await requireAgentAccess(agentId, session)) {
    return NextResponse.json({ error: '无权使用该智能体' }, { status: 404 })
  }

  // 定时任务字段
  const scheduleType = (body.scheduleType as string) || 'none'
  const cronExpression = (body.cronExpression as string) || ''
  const intervalMinutes = Number(body.intervalMinutes) || 0
  const scheduleEnabled = !!body.scheduleEnabled
  const prompt = (body.prompt as string) || ''
  const autoExecute = body.autoExecute === true && !scheduleEnabled
  if (!['none', 'cron', 'interval'].includes(scheduleType) || typeof cronExpression !== 'string' || cronExpression.length > 200 || typeof prompt !== 'string' || prompt.length > 8000) {
    return NextResponse.json({ error: '调度参数不合法' }, { status: 400 })
  }

  if (autoExecute) {
    const quotaGate = await enforceUsageQuota(session)
    if (!quotaGate.ok) return quotaGate.response
  }

  // 校验 cron 表达式
  if (scheduleEnabled && scheduleType === 'cron') {
    const v = validateCronExpression(cronExpression)
    if (!v.valid) return NextResponse.json({ error: v.error }, { status: 400 })
  }
  if (scheduleEnabled && scheduleType === 'interval' && intervalMinutes <= 0) {
    return NextResponse.json({ error: '间隔分钟数需大于 0' }, { status: 400 })
  }

  // 计算下次执行时间
  const nextRunAt = scheduleEnabled
    ? calculateNextRun(scheduleType as never, cronExpression, intervalMinutes)
    : null

  const task = await db.task.create({
    data: {
      agentId,
      title: title.trim(),
      description: description || '',
      priority: priority || 'medium',
      status: 'pending',
      progress: 0,
      dueDate: parsedDueDate,
      scheduleType,
      cronExpression,
      intervalMinutes,
      scheduleEnabled,
      prompt: prompt || description || title,
      nextRunAt,
      createdBy: session.userId,
    },
  })
  if (autoExecute) {
    void executeScheduledTask(task.id).catch(() => {})
  }
  return NextResponse.json({ task, autoExecute })
}
