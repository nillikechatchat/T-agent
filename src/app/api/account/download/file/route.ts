import { NextRequest, NextResponse } from 'next/server'
import { exportAccountData } from '@/lib/account-data'
import { verifyDownloadToken } from '@/lib/download-token'

export const dynamic = 'force-dynamic'

// GET /api/account/download/file?token=... — 下载账号数据 JSON（凭签名令牌，无需 cookie）
export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get('token') || ''
  const userId = verifyDownloadToken('account-export', token)
  if (!userId) {
    return NextResponse.json({ error: '下载链接无效或已过期' }, { status: 403 })
  }
  const data = await exportAccountData(userId)
  if (!data) {
    return NextResponse.json({ error: '用户不存在' }, { status: 404 })
  }
  const safeUsername = data.account.username.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40) || 'user'
  const filename = `t-agent-account-${safeUsername}-${data.exportedAt.slice(0, 10)}.json`
  return new NextResponse(JSON.stringify(data, null, 2), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    },
  })
}
