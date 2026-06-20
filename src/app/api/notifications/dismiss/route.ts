import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

// 标记通知为已删除（持久化到 Setting 表）
// POST { id } - 添加到 dismissed 列表
// DELETE { id } - 从 dismissed 列表移除
const SETTING_KEY = 'notifications.dismissed'

async function getDismissed(): Promise<string[]> {
  const setting = await db.setting.findUnique({ where: { key: SETTING_KEY } })
  if (!setting || !setting.value) return []
  try {
    return JSON.parse(setting.value) as string[]
  } catch {
    return []
  }
}

async function saveDismissed(ids: string[]) {
  const unique = Array.from(new Set(ids)).slice(-200) // 最多保留 200 条
  await db.setting.upsert({
    where: { key: SETTING_KEY },
    update: { value: JSON.stringify(unique), category: 'notification' },
    create: { key: SETTING_KEY, value: JSON.stringify(unique), category: 'notification' },
  })
}

export async function POST(req: NextRequest) {
  try {
    const { id } = await req.json()
    if (!id) return NextResponse.json({ error: 'id 必填' }, { status: 400 })
    const dismissed = await getDismissed()
    if (!dismissed.includes(id)) {
      dismissed.push(id)
      await saveDismissed(dismissed)
    }
    return NextResponse.json({ ok: true, dismissed: id })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const url = new URL(req.url)
    const id = url.searchParams.get('id')
    if (!id) return NextResponse.json({ error: 'id 必填' }, { status: 400 })
    const dismissed = await getDismissed()
    const next = dismissed.filter((d) => d !== id)
    await saveDismissed(next)
    return NextResponse.json({ ok: true, restored: id })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
