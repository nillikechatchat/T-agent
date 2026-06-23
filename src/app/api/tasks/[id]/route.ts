import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { calculateNextRun, validateCronExpression } from '@/lib/scheduler'

export const dynamic = 'force-dynamic'

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = await req.json()

  // 先读取当前任务，用于合并调度配置后重算 nextRunAt
  const current = await db.task.findUnique({ where: { id } })
  if (!current) return NextResponse.json({ error: '任务不存在' }, { status: 404 })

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

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  await db.task.delete({ where: { id } })
  return NextResponse.json({ ok: true })
}
