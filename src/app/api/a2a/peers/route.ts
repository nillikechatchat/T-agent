import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const peers = await db.a2APeer.findMany({ orderBy: { name: 'asc' } })
    return NextResponse.json({ peers })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const body = await req.json()
    const { name, agentCardUrl, autoDiscover = true } = body

    if (!name || !agentCardUrl) {
      return NextResponse.json({ error: 'name and agentCardUrl are required' }, { status: 400 })
    }

    let cachedCard: string | null = null
    if (autoDiscover) {
      try {
        const response = await fetch(agentCardUrl, { signal: AbortSignal.timeout(10_000) })
        if (response.ok) cachedCard = JSON.stringify(await response.json())
      } catch {
        // 自动发现失败不阻塞创建
      }
    }

    const peer = await db.a2APeer.create({
      data: {
        name,
        agentCardUrl,
        autoDiscover,
        lastDiscovered: cachedCard ? new Date() : null,
        cachedCard,
      },
    })

    return NextResponse.json({ peer })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
