import { NextRequest, NextResponse } from 'next/server'
import {
  exportPersonalPreferences,
  importPersonalPreferences,
  normalizePersonalPreferencesPayload,
} from '@/lib/personal-preferences'
import { requireSession } from '@/lib/session-guard'
import { readJsonBody } from '@/lib/json-body'

const MAX_BODY_BYTES = 64 * 1024

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  return NextResponse.json(await exportPersonalPreferences(session.userId))
}

export async function PUT(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const parsed = await readJsonBody(req, MAX_BODY_BYTES)
  if (!parsed.ok) return parsed.response
  const body = parsed.body as Record<string, unknown>
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: '请求体必须是 JSON 对象' }, { status: 400 })
  }
  const source = body.preferences && typeof body.preferences === 'object' && !Array.isArray(body.preferences)
    ? body.preferences
    : body
  const payload = normalizePersonalPreferencesPayload(source)
  if (!payload) {
    return NextResponse.json({ error: '偏好载荷无效' }, { status: 400 })
  }
  if (Object.keys(payload).length === 0) {
    return NextResponse.json({ error: '没有可导入的偏好字段' }, { status: 400 })
  }
  const result = await importPersonalPreferences(session.userId, payload)
  return NextResponse.json(result)
}
