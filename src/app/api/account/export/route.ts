import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { signDownloadToken } from '@/lib/download-token'

export const dynamic = 'force-dynamic'

// POST /api/account/export — 签发一次性账号数据导出下载链接（需登录 + CSRF）
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const token = signDownloadToken('account-export', session.userId)
  return NextResponse.json({
    url: `/api/account/download/file?token=${encodeURIComponent(token)}`,
    expiresInSeconds: 300,
  })
}
