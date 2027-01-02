import { NextRequest, NextResponse } from 'next/server'
import { requireAgentAccess, requireAgentWriteAccess } from '@/lib/agent-access'
import {
  INBOX_PRIORITIES,
  INBOX_KINDS,
  INBOX_SOURCES,
  INBOX_STATUSES,
  listInboxItems,
  upsertInboxItem,
  type InboxPriority,
  type InboxKind,
  type InboxSource,
  type InboxStatus,
} from '@/lib/personal-inbox'
import { requireSession } from '@/lib/session-guard'
import { parseBoundedInt } from '@/lib/query-filter-input'
import { readPersonalJsonBody } from '@/lib/personal-json-body'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentAccess(id, session)) return NextResponse.json({ error: '未找到' }, { status: 404 })
  const search = req.nextUrl.searchParams
  const status = search.get('status') || ''
  const source = search.get('source') || ''
  const limit = parseBoundedInt(search.get('limit'), 50, 1, 200)
  const items = await listInboxItems(id, {
    status: (INBOX_STATUSES as readonly string[]).includes(status) ? status as InboxStatus : '',
    source: (INBOX_SOURCES as readonly string[]).includes(source) ? source as InboxSource : '',
    limit,
  })
  return NextResponse.json({ items })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentWriteAccess(id, session)) {
    return NextResponse.json({ error: '无权操作该智能体' }, { status: 403 })
  }
  const parsed = await readPersonalJsonBody(req)
  if (!parsed.ok) return parsed.response
  const body = parsed.body as Record<string, unknown>
  if (typeof body.title !== 'string' || !body.title.trim()) {
    return NextResponse.json({ error: 'title 必填' }, { status: 400 })
  }
  const parseDate = (value: unknown): Date | null => {
    if (typeof value !== 'string' || !value) return null
    const date = new Date(value)
    return Number.isNaN(date.getTime()) ? null : date
  }
  const source = (INBOX_SOURCES as readonly string[]).includes(body.source as string)
    ? body.source as InboxSource
    : 'manual'
  const priority = (INBOX_PRIORITIES as readonly string[]).includes(body.priority as string)
    ? body.priority as InboxPriority
    : 'medium'
  const item = await upsertInboxItem({
    agentId: id,
    source,
    externalId: typeof body.externalId === 'string' ? body.externalId : '',
    kind: (INBOX_KINDS as readonly string[]).includes(body.kind as string)
      ? body.kind as InboxKind
      : undefined,
    title: body.title,
    summary: typeof body.summary === 'string' ? body.summary : '',
    content: typeof body.content === 'string' ? body.content : '',
    sender: typeof body.sender === 'string' ? body.sender : '',
    url: typeof body.url === 'string' ? body.url : '',
    priority,
    occurredAt: parseDate(body.occurredAt),
    dueAt: parseDate(body.dueAt),
    metadata: body.metadata && typeof body.metadata === 'object'
      ? body.metadata as Record<string, unknown>
      : {},
  })
  return NextResponse.json({ item }, { status: 201 })
}
