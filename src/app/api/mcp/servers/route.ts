import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'

export const dynamic = 'force-dynamic'

// GET /api/mcp/servers — 返回所有 MCP 服务器
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const servers = await db.mcpServer.findMany({
      orderBy: { createdAt: 'asc' },
    })
    return NextResponse.json({ servers })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}

// POST /api/mcp/servers — 创建新 MCP 服务器
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const body = await req.json()
    const { name, description, transport, command, args, url, env, enabled, autoConnect } = body

    if (!name || typeof name !== 'string') {
      return NextResponse.json({ error: 'name 必填' }, { status: 400 })
    }

    const server = await db.mcpServer.create({
      data: {
        name,
        description: String(description || ''),
        transport: String(transport || 'stdio'),
        command: String(command || ''),
        args: typeof args === 'string' ? args : JSON.stringify(args ?? []),
        url: String(url || ''),
        env: typeof env === 'string' ? env : JSON.stringify(env ?? {}),
        enabled: enabled !== undefined ? Boolean(enabled) : true,
        autoConnect: Boolean(autoConnect || false),
      },
    })
    return NextResponse.json({ server }, { status: 201 })
  } catch (e) {
    // 唯一约束冲突（name 重复）
    if ((e as Error).message?.includes('Unique constraint')) {
      return NextResponse.json({ error: '服务器名已存在' }, { status: 409 })
    }
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
