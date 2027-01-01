import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { readJsonBody } from '@/lib/json-body'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const key = new URL(req.url).searchParams.get('key')
  if (!key) return NextResponse.json({ error: '缺少 key 参数' }, { status: 400 })

  const pref = await db.userPreference.findUnique({
    where: { userId_key: { userId: session.userId, key } },
  })

  return NextResponse.json({ value: pref?.value || '' })
}

export async function PUT(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const parsed = await readJsonBody<{ key?: string; value?: unknown }>(req)
  if (!parsed.ok) return parsed.response
  const body = parsed.body
  const { key, value } = body

  if (!key || value === undefined) {
    return NextResponse.json({ error: '缺少 key 或 value' }, { status: 400 })
  }

  await db.userPreference.upsert({
    where: { userId_key: { userId: session.userId, key } },
    create: { userId: session.userId, key, value: String(value) },
    update: { value: String(value) },
  })

  return NextResponse.json({ ok: true })
}
