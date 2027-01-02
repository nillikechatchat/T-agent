import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { getVersionInfo } from '@/lib/updater'

export const dynamic = 'force-dynamic'

// 获取当前版本信息
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const info = await getVersionInfo()
    return NextResponse.json(info)
  } catch {
    return NextResponse.json(
      { error: '获取版本信息失败，请稍后重试' },
      { status: 500 }
    )
  }
}
