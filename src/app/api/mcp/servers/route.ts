import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { readJsonBody } from '@/lib/json-body'
import { getAllMcpServers, parseMcpDefForDb } from '@/lib/mcp-catalog'

export const dynamic = 'force-dynamic'

// GET /api/mcp/servers — 返回所有 MCP 服务器
// 首次访问时若数据库为空，自动从预置目录种子化 19 个默认 MCP 服务器
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    let servers = await db.mcpServer.findMany({
      orderBy: { createdAt: 'asc' },
    })

    // 首次访问：数据库为空时从 catalog 种子化预置 MCP 服务器
    // 用户删除后不会重新种子化（数据库不为空）
    if (servers.length === 0) {
      const defs = getAllMcpServers()
      const creates: Promise<unknown>[] = []
      for (const def of defs) {
        try {
          const data = parseMcpDefForDb(def)
          creates.push(
            db.mcpServer.create({
              data: {
                name: data.name,
                description: data.description,
                transport: data.transport,
                command: data.command,
                args: data.args,
                url: data.url,
                env: data.env,
                enabled: false,       // 默认不启用，用户按需开启
                autoConnect: false,
              },
            })
          )
        } catch {
          // 单个种子化失败不阻塞其他
        }
      }
      if (creates.length > 0) {
        // 用 allSettled 避免单个 create 失败导致整批失败
        await Promise.allSettled(creates)
        servers = await db.mcpServer.findMany({ orderBy: { createdAt: 'asc' } })
      }
    }

    return NextResponse.json({ servers })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}

// POST /api/mcp/servers — 创建新 MCP 服务器
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '需要管理员权限' }, { status: 403 })
  }

  try {
    const parsed = await readJsonBody<any>(req)
    if (!parsed.ok) return parsed.response
    const body = parsed.body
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
