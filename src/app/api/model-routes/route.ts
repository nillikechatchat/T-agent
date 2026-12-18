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
import { parseModelRouteData } from '@/lib/protocol-stack/types'
import { withApiMetrics } from '@/lib/api-response-metrics'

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
  const body = await req.json().catch(() => null)
  const data = parseModelRouteData(body)
  if (!data) return withApiMetrics(req, NextResponse.json({ error: '参数非法' }, { status: 400 }))
  const route = await addRoute(data)
  return withApiMetrics(req, NextResponse.json({ route }, { status: 201 }))
}

// PATCH - update route
export async function PATCH(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return withApiMetrics(req, session.response)
  if (session.role !== 'admin') return withApiMetrics(req, NextResponse.json({ error: '需要管理员权限' }, { status: 403 }))
  const body = await req.json().catch(() => ({}))
  const { id, ...data } = body as { id?: string } & Record<string, unknown>
  if (!id) return withApiMetrics(req, NextResponse.json({ error: '缺少 id' }, { status: 400 }))
  const route = await updateRoute(id, data)
  return withApiMetrics(req, NextResponse.json({ route }))
}

// PUT - update global routing load-balance strategy
export async function PUT(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return withApiMetrics(req, session.response)
  if (session.role !== 'admin') return withApiMetrics(req, NextResponse.json({ error: '需要管理员权限' }, { status: 403 }))
  const body = await req.json().catch(() => ({}))
  const strategy = body.strategy as LoadBalanceStrategy | undefined
  if (
    !strategy ||
    !['weighted_score', 'latency_first', 'cost_first', 'round_robin'].includes(
      strategy
    )
  ) {
    return withApiMetrics(req, NextResponse.json({ error: '无效的路由负载策略' }, { status: 400 }))
  }
  await db.setting.upsert({
    where: { key: 'routing.strategy' },
    update: { value: strategy, category: 'model' },
    create: {
      key: 'routing.strategy',
      value: strategy,
      category: 'model',
      secret: false,
    },
  })
  return withApiMetrics(req, NextResponse.json({ ok: true, strategy }))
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
