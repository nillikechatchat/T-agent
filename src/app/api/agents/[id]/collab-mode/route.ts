import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { getCollabMode, setCollabMode } from '@/lib/collab-mode'
import type { CollabMode } from '@/lib/collab-mode'

export const dynamic = 'force-dynamic'

const VALID_MODES: CollabMode[] = ['confirm_each', 'on_exception', 'post_audit']

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const { id } = await params
  const mode = await getCollabMode(id)
  return NextResponse.json({ mode })
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const { id } = await params
  const body = await req.json()
  const mode = body.mode as CollabMode

  if (!VALID_MODES.includes(mode)) {
    return NextResponse.json({ error: `无效的协作模式，可选值: ${VALID_MODES.join(', ')}` }, { status: 400 })
  }

  await setCollabMode(id, mode)
  return NextResponse.json({ mode })
}
