import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { readJsonBody } from '@/lib/json-body'

export const dynamic = 'force-dynamic'

const MAX_KEY_LENGTH = 120
const MAX_VALUE_LENGTH = 20_000
const RESERVED_KEY_PREFIXES = ['billing.', 'onboarding.', 'subscription.', 'routing.', 'security.', 'admin.']
const ALLOWED_KEY_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_.:-]*$/

function isValidUserPreferenceKey(key: string): boolean {
  if (key.length > MAX_KEY_LENGTH || !ALLOWED_KEY_PATTERN.test(key)) return false
  return !RESERVED_KEY_PREFIXES.some((prefix) => key.toLowerCase().startsWith(prefix))
}

export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const key = new URL(req.url).searchParams.get('key')
  if (!key || !isValidUserPreferenceKey(key)) {
    return NextResponse.json({ error: '无效的 key 参数' }, { status: 400 })
  }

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

  if (typeof key !== 'string' || value === undefined || !isValidUserPreferenceKey(key)) {
    return NextResponse.json({ error: '缺少 key 或 value' }, { status: 400 })
  }
  const serialized = typeof value === 'string' ? value : JSON.stringify(value)
  if (serialized === undefined || serialized.length > MAX_VALUE_LENGTH) {
    return NextResponse.json({ error: `value 长度不能超过 ${MAX_VALUE_LENGTH} 字符` }, { status: 400 })
  }

  await db.userPreference.upsert({
    where: { userId_key: { userId: session.userId, key } },
    create: { userId: session.userId, key, value: serialized },
    update: { value: serialized },
  })

  return NextResponse.json({ ok: true })
}
