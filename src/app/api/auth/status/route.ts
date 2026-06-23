import { NextResponse } from 'next/server'
import { getSession, ensureDefaultAdmin } from '@/lib/auth'

export const dynamic = 'force-dynamic'

// GET /api/auth/status — 检查登录状态
export async function GET(req: Request) {
  await ensureDefaultAdmin()
  const cookie = req.headers.get('cookie') || ''
  const match = cookie.match(/t-agent-session=([^;]+)/)
  const session = await getSession(match?.[1])

  if (!session) {
    return NextResponse.json({ authenticated: false })
  }

  return NextResponse.json({
    authenticated: true,
    user: { id: session.userId, username: session.username },
  })
}
