import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'

export const dynamic = 'force-dynamic'

// 标记通知为已删除（持久化到 Setting 表，按用户隔离）
// POST { id } - 添加到 dismissed 列表
// DELETE { id } - 从 dismissed 列表移除
function getSettingKey(userId: string): string {
  return `notifications.dismissed:${userId}`
}

async function getDismissed(userId: string): Promise<string[]> {
  const setting = await db.setting.findUnique({ where: { key: getSettingKey(userId) } })
  if (!setting || !setting.value) return []
  try {
    return JSON.parse(setting.value) as string[]
  } catch {
    return []
  }
}

async function saveDismissed(userId: string, ids: string[]) {
  const unique = Array.from(new Set(ids)).slice(-200) // 最多保留 200 条
  const key = getSettingKey(userId)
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

    const { id } = await req.json()
    if (!id) return NextResponse.json({ error: 'id 必填' }, { status: 400 })
    const dismissed = await getDismissed(session.userId)
    if (!dismissed.includes(id)) {
      dismissed.push(id)
      await saveDismissed(session.userId, dismissed)
    }
    return NextResponse.json({ ok: true, dismissed: id })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const session = await requireSession(req)
    if (!session.ok) return session.response

    const url = new URL(req.url)
    const id = url.searchParams.get('id')
    if (!id) return NextResponse.json({ error: 'id 必填' }, { status: 400 })
    const dismissed = await getDismissed(session.userId)
    const next = dismissed.filter((d) => d !== id)
    await saveDismissed(session.userId, next)
    return NextResponse.json({ ok: true, restored: id })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
