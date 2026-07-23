import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { addProvider, listProviders, updateProvider, deleteProvider } from '@/lib/protocol-stack/provider-registry'
import { parseModelProviderData } from '@/lib/protocol-stack/types'

export const dynamic = 'force-dynamic'

// GET - list providers
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const providers = await listProviders()
  return NextResponse.json({ providers })
}

// POST - add provider
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') return NextResponse.json({ error: '需要管理员权限' }, { status: 403 })
  const body = await req.json().catch(() => null)
  const data = parseModelProviderData(body)
  if (!data) return NextResponse.json({ error: '参数非法' }, { status: 400 })
  const provider = await addProvider(data)
  return NextResponse.json({ provider }, { status: 201 })
}

// PATCH - update provider
export async function PATCH(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') return NextResponse.json({ error: '需要管理员权限' }, { status: 403 })
  const body = await req.json().catch(() => ({}))
  const { id, ...data } = body as { id?: string } & Record<string, unknown>
  if (!id) return NextResponse.json({ error: '缺少 id' }, { status: 400 })
  const provider = await updateProvider(id, data)
  return NextResponse.json({ provider })
}

// DELETE - delete provider
export async function DELETE(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') return NextResponse.json({ error: '需要管理员权限' }, { status: 403 })
  const { searchParams } = new URL(req.url)
  const id = searchParams.get('id')
  if (!id) return NextResponse.json({ error: '缺少 id' }, { status: 400 })
  await deleteProvider(id)
  return NextResponse.json({ deleted: true })
}
