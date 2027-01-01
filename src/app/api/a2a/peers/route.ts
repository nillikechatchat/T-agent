import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { readJsonBody } from '@/lib/json-body'
import { validateA2APeerInput } from '@/lib/a2a-peer-input'

export const dynamic = 'force-dynamic'
const MAX_AGENT_CARD_BYTES = 256 * 1024

export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '需要管理员权限' }, { status: 403 })
  }

  try {
    const peers = await db.a2APeer.findMany({ orderBy: { name: 'asc' } })
    return NextResponse.json({ peers })
  } catch {
    return NextResponse.json({ error: '操作失败' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '需要管理员权限' }, { status: 403 })
  }

  try {
    const parsed = await readJsonBody(req)
    if (!parsed.ok) return parsed.response
    const validated = validateA2APeerInput(parsed.body)
    if (!validated.ok) return NextResponse.json({ error: validated.error }, { status: 400 })
    const { name, agentCardUrl, autoDiscover } = validated.value

    let cachedCard: string | null = null
    if (autoDiscover) {
      try {
        const response = await fetch(agentCardUrl, { signal: AbortSignal.timeout(10_000) })
        if (response.ok) {
          const text = await response.text()
          if (text.length <= MAX_AGENT_CARD_BYTES) {
            cachedCard = JSON.stringify(JSON.parse(text))
          }
        }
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
  } catch {
    return NextResponse.json({ error: '操作失败' }, { status: 500 })
  }
}
