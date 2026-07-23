import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { addRoute, listRoutes, updateRoute, deleteRoute } from '@/lib/protocol-stack/route-engine'
import { parseModelRouteData } from '@/lib/protocol-stack/types'

export const dynamic = 'force-dynamic'

// GET - list routes
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const routes = await listRoutes()
  return NextResponse.json({ routes })
}

// POST - add route
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') return NextResponse.json({ error: '需要管理员权限' }, { status: 403 })
  const body = await req.json().catch(() => null)
  const data = parseModelRouteData(body)
  if (!data) return NextResponse.json({ error: '参数非法' }, { status: 400 })
  const route = await addRoute(data)
  return NextResponse.json({ route }, { status: 201 })
}

// PATCH - update route
export async function PATCH(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') return NextResponse.json({ error: '需要管理员权限' }, { status: 403 })
  const body = await req.json().catch(() => ({}))
  const { id, ...data } = body as { id?: string } & Record<string, unknown>
  if (!id) return NextResponse.json({ error: '缺少 id' }, { status: 400 })
  const route = await updateRoute(id, data)
  return NextResponse.json({ route })
}

// DELETE - delete route
export async function DELETE(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') return NextResponse.json({ error: '需要管理员权限' }, { status: 403 })
  const { searchParams } = new URL(req.url)
  const id = searchParams.get('id')
  if (!id) return NextResponse.json({ error: '缺少 id' }, { status: 400 })
  await deleteRoute(id)
  return NextResponse.json({ deleted: true })
}
