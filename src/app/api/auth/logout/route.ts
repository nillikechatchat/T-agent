import { NextResponse } from 'next/server'
import { destroySession } from '@/lib/auth'

export const dynamic = 'force-dynamic'

// POST /api/auth/logout — 登出
export async function POST(req: Request) {
  const cookie = req.headers.get('cookie') || ''
  const match = cookie.match(/t-agent-session=([^;]+)/)
  if (match) {
    await destroySession(match[1])
  }
  const res = NextResponse.json({ ok: true })
  res.cookies.delete('t-agent-session')
  return res
}
