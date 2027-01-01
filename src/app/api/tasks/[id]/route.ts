import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { calculateNextRun, validateCronExpression } from '@/lib/scheduler'
import { requireSession } from '@/lib/session-guard'
import { requireAgentAccess } from '@/lib/agent-access'
import { readJsonBody } from '@/lib/json-body'

export const dynamic = 'force-dynamic'

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  // 鉴权
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const { id } = await params
  const parsed = await readJsonBody<any>(req)
  if (!parsed.ok) return parsed.response
  const body = parsed.body

  // 先读取当前任务，用于合并调度配置后重算 nextRunAt
  const current = await db.task.findUnique({ where: { id } })
  if (!current) return NextResponse.json({ error: '任务不存在' }, { status: 404 })

  // 校验所有权：admin 可改任何任务，普通用户只能改自己创建的
  if (session.role !== 'admin' && current.createdBy !== session.userId &&
      !await requireAgentAccess(current.agentId, session)) {
    return NextResponse.json({ error: '无权操作' }, { status: 403 })
  }
  if (body.agentId !== undefined && body.agentId !== current.agentId &&
    !await requireAgentAccess(String(body.agentId), session)) {
    return NextResponse.json({ error: '无权使用目标智能体' }, { status: 404 })
  }

  // 合并调度相关字段
  const scheduleType = body.scheduleType !== undefined ? (body.scheduleType as string) : current.scheduleType
  const cronExpression = body.cronExpression !== undefined ? (body.cronExpression as string) : current.cronExpression
  const intervalMinutes = body.intervalMinutes !== undefined ? Number(body.intervalMinutes) : current.intervalMinutes
  const scheduleEnabled = body.scheduleEnabled !== undefined ? !!body.scheduleEnabled : current.scheduleEnabled
  const prompt = body.prompt !== undefined ? (body.prompt as string) : current.prompt

  // 校验
  if (scheduleEnabled && scheduleType === 'cron') {
    const v = validateCronExpression(cronExpression)
    if (!v.valid) return NextResponse.json({ error: v.error }, { status: 400 })
  }
  if (scheduleEnabled && scheduleType === 'interval' && intervalMinutes <= 0) {
    return NextResponse.json({ error: '间隔分钟数需大于 0' }, { status: 400 })
  }

  // 判断是否需要重算 nextRunAt：调度配置有变化时重算
  const scheduleChanged =
    body.scheduleType !== undefined ||
    body.cronExpression !== undefined ||
    body.intervalMinutes !== undefined ||
    body.scheduleEnabled !== undefined

  const nextRunAt = scheduleEnabled
    ? calculateNextRun(scheduleType as never, cronExpression, intervalMinutes)
    : null

  const task = await db.task.update({
    where: { id },
    data: {
      ...(body.agentId !== undefined && { agentId: String(body.agentId) }),
      ...(body.title !== undefined && { title: body.title }),
      ...(body.description !== undefined && { description: body.description }),
      ...(body.status !== undefined && { status: body.status }),
      ...(body.priority !== undefined && { priority: body.priority }),
      ...(body.progress !== undefined && { progress: body.progress }),
      ...(body.result !== undefined && { result: body.result }),
      ...(body.scheduleType !== undefined && { scheduleType }),
      ...(body.cronExpression !== undefined && { cronExpression }),
      ...(body.intervalMinutes !== undefined && { intervalMinutes }),
      ...(body.scheduleEnabled !== undefined && { scheduleEnabled }),
      ...(body.prompt !== undefined && { prompt }),
      // 调度配置变化或显式启用/禁用时，更新 nextRunAt
      ...(scheduleChanged && { nextRunAt }),
    },
  })
  return NextResponse.json({ task })
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  // 鉴权
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const { id } = await params

  // 校验所有权：admin 可删任何任务，普通用户只能删自己创建的
  const existing = await db.task.findUnique({ where: { id } })
  if (!existing) return NextResponse.json({ error: '任务不存在' }, { status: 404 })
  if (session.role !== 'admin' && existing.createdBy !== session.userId &&
      !await requireAgentAccess(existing.agentId, session)) {
    return NextResponse.json({ error: '无权操作' }, { status: 403 })
  }

  await db.task.delete({ where: { id } })
  return NextResponse.json({ ok: true })
}
