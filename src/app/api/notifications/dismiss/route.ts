import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { getDismissedNotifications, notificationDismissedKey } from '@/lib/notifications'
import { readJsonBody } from '@/lib/json-body'

const MAX_BODY_BYTES = 64 * 1024

export const dynamic = 'force-dynamic'
const MAX_NOTIFICATION_ID_LENGTH = 200

// 标记通知为已删除（持久化到 Setting 表，按用户隔离）
// POST { id } - 添加到 dismissed 列表
// DELETE { id } - 从 dismissed 列表移除
async function saveDismissed(userId: string, ids: string[]) {
  const unique = Array.from(new Set(ids)).slice(-200) // 最多保留 200 条
  const key = notificationDismissedKey(userId)
  await db.setting.upsert({
    where: { key },
    update: { value: JSON.stringify(unique), category: 'notification' },
    create: { key, value: JSON.stringify(unique), category: 'notification' },
  })
}

export async function POST(req: NextRequest) {
  try {
    const session = await requireSession(req)
    if (!session.ok) return session.response

    const parsed = await readJsonBody<{ id?: unknown }>(req, MAX_BODY_BYTES)
    if (!parsed.ok) return parsed.response
    const body = parsed.body
    if (!body || typeof body !== 'object' || Array.isArray(body) ||
        typeof body.id !== 'string' || !body.id.trim() || body.id.length > MAX_NOTIFICATION_ID_LENGTH) {
      return NextResponse.json({ error: 'id 必填且不超过 200 字符' }, { status: 400 })
    }
    const id = body.id
    const dismissed = await getDismissedNotifications(session.userId)
    if (!dismissed.includes(id)) {
      dismissed.push(id)
      await saveDismissed(session.userId, dismissed)
    }
    return NextResponse.json({ ok: true, dismissed: id })
  } catch {
    return NextResponse.json({ error: '操作失败' }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const session = await requireSession(req)
    if (!session.ok) return session.response

    const url = new URL(req.url)
    const id = url.searchParams.get('id')
    if (!id || id.length > MAX_NOTIFICATION_ID_LENGTH) {
      return NextResponse.json({ error: 'id 必填且不超过 200 字符' }, { status: 400 })
    }
    const dismissed = await getDismissedNotifications(session.userId)
    const next = dismissed.filter((d) => d !== id)
    await saveDismissed(session.userId, next)
    return NextResponse.json({ ok: true, restored: id })
  } catch {
    return NextResponse.json({ error: '操作失败' }, { status: 500 })
  }
}
