import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import {
  addRoute,
  listRoutes,
  updateRoute,
  deleteRoute,
  getRoutingLoadAnalytics,
  type LoadBalanceStrategy,
} from '@/lib/protocol-stack/route-engine'
import { parseModelRouteData, TASK_TYPES } from '@/lib/protocol-stack/types'
import { withApiMetrics } from '@/lib/api-response-metrics'
import { readJsonBody } from '@/lib/json-body'

const MAX_MODEL_ROUTE_BODY_BYTES = 64 * 1024

export const dynamic = 'force-dynamic'

// GET - list routes
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return withApiMetrics(req, session.response)
  const includeGlobal = session.role === 'admin'
  const { searchParams } = new URL(req.url)
  const days = Math.min(90, Math.max(1, Number(searchParams.get('days')) || 14))
  const [routes, analytics] = await Promise.all([
    includeGlobal ? listRoutes() : [],
    includeGlobal ? getRoutingLoadAnalytics(days) : Promise.resolve(null),
  ])
  return withApiMetrics(req, NextResponse.json({
    routes,
    strategy: analytics?.strategy ?? 'weighted_score',
    analytics,
  }))
}

// POST - add route
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return withApiMetrics(req, session.response)
  if (session.role !== 'admin') return withApiMetrics(req, NextResponse.json({ error: '需要管理员权限' }, { status: 403 }))
  const parsed = await readJsonBody(req, MAX_MODEL_ROUTE_BODY_BYTES)
  if (!parsed.ok) return withApiMetrics(req, parsed.response)
  const data = parseModelRouteData(parsed.body)
  if (!data) return withApiMetrics(req, NextResponse.json({ error: '参数非法' }, { status: 400 }))
  const route = await addRoute(data)
  return withApiMetrics(req, NextResponse.json({ route }, { status: 201 }))
}

// PATCH - update route
export async function PATCH(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return withApiMetrics(req, session.response)
  if (session.role !== 'admin') return withApiMetrics(req, NextResponse.json({ error: '需要管理员权限' }, { status: 403 }))
  const parsed = await readJsonBody(req, MAX_MODEL_ROUTE_BODY_BYTES)
  if (!parsed.ok) return withApiMetrics(req, parsed.response)
  const body = parsed.body
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return withApiMetrics(req, NextResponse.json({ error: '请求体格式错误' }, { status: 400 }))
  }
  const { id, ...data } = body as { id?: unknown } & Record<string, unknown>
  if (typeof id !== 'string' || !id.trim()) {
    return withApiMetrics(req, NextResponse.json({ error: '缺少 id' }, { status: 400 }))
  }
  const allowed = ['name', 'taskType', 'providerId', 'modelName', 'priority', 'maxTokens', 'temperature'] as const
  const numericFields: readonly string[] = ['priority', 'maxTokens', 'temperature']
  for (const [key, value] of Object.entries(data)) {
    if (!(allowed as readonly string[]).includes(key)) {
      return withApiMetrics(req, NextResponse.json({ error: `不允许更新字段: ${key}` }, { status: 400 }))
    }
    if (numericFields.includes(key)) {
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        return withApiMetrics(req, NextResponse.json({ error: `字段 ${key} 必须是有限数字` }, { status: 400 }))
      }
      continue
    }
    if (key === 'taskType') {
      if (typeof value !== 'string' || !(TASK_TYPES as readonly string[]).includes(value)) {
        return withApiMetrics(req, NextResponse.json({ error: '无效的 taskType' }, { status: 400 }))
      }
      continue
    }
    if (typeof value !== 'string' || !value.trim()) {
      return withApiMetrics(req, NextResponse.json({ error: `字段 ${key} 类型非法` }, { status: 400 }))
    }
  }
  const route = await updateRoute(id, data)
  return withApiMetrics(req, NextResponse.json({ route }))
}

// PUT - update global routing load-balance strategy
export async function PUT(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return withApiMetrics(req, session.response)
  if (session.role !== 'admin') return withApiMetrics(req, NextResponse.json({ error: '需要管理员权限' }, { status: 403 }))
  const parsed = await readJsonBody(req, MAX_MODEL_ROUTE_BODY_BYTES)
  if (!parsed.ok) return withApiMetrics(req, parsed.response)
  const body = parsed.body
  const strategy = body?.strategy as unknown
  if (
    typeof strategy !== 'string' ||
    !['weighted_score', 'latency_first', 'cost_first', 'round_robin'].includes(
      strategy
    )
  ) {
    return withApiMetrics(req, NextResponse.json({ error: '无效的路由负载策略' }, { status: 400 }))
  }
  const validStrategy = strategy as LoadBalanceStrategy
  await db.setting.upsert({
    where: { key: 'routing.strategy' },
    update: { value: validStrategy, category: 'model' },
    create: {
      key: 'routing.strategy',
      value: validStrategy,
      category: 'model',
      secret: false,
    },
  })
  return withApiMetrics(req, NextResponse.json({ ok: true, strategy: validStrategy }))
}

// DELETE - delete route
export async function DELETE(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return withApiMetrics(req, session.response)
  if (session.role !== 'admin') return withApiMetrics(req, NextResponse.json({ error: '需要管理员权限' }, { status: 403 }))
  const { searchParams } = new URL(req.url)
  const id = searchParams.get('id')
  if (!id) return withApiMetrics(req, NextResponse.json({ error: '缺少 id' }, { status: 400 }))
  await deleteRoute(id)
  return withApiMetrics(req, NextResponse.json({ deleted: true }))
}
