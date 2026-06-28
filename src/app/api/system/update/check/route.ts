import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { checkUpdate } from '@/lib/updater'

export const dynamic = 'force-dynamic'

// 检查更新：对比本地与远程 main 分支
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  // 仅 admin 可执行更新检查（普通用户也能看，但执行更新需 admin）
  try {
    const status = await checkUpdate()
    return NextResponse.json(status)
  } catch (e) {
    return NextResponse.json(
      {
        hasUpdate: false,
        error: `检查更新失败：${(e as Error).message}`,
      },
      { status: 500 }
    )
  }
}
