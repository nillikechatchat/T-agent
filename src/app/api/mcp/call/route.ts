import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { mcpClientManager } from '@/lib/mcp-client'
import { mcpRateLimit } from '@/lib/rate-limit'
import { readJsonBody } from '@/lib/json-body'
import { isBoundedToolArgs, MAX_TOOL_ARGS_BYTES, MAX_TOOL_NAME_LENGTH } from '@/lib/tool-call-input'

export const dynamic = 'force-dynamic'

// POST /api/mcp/call — 调用 MCP 工具
// body: { serverId, toolName, args }
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  // MCP 直调可触达任意外部 MCP server 工具，仅限管理员显式调用；
  // 普通用户应通过聊天内置工具与授权策略执行，避免绕过工具守卫和审批。
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '仅管理员可直接调用 MCP 工具' }, { status: 403 })
  }

  // 限流：MCP 工具可能触发外部系统调用并产生费用，按用户限制调用频率
  const limited = await mcpRateLimit(session.userId)
  if (limited) return limited

  try {
    const parsed = await readJsonBody<{
      serverId?: unknown; toolName?: unknown; args?: unknown
    }>(req)
    if (!parsed.ok) return parsed.response
    const { serverId, toolName, args } = parsed.body
    if (typeof serverId !== 'string' || !serverId.trim() || serverId.length > 200) {
      return NextResponse.json({ error: 'serverId 必填且不超过 200 字符' }, { status: 400 })
    }
    if (typeof toolName !== 'string' || !toolName.trim() || toolName.length > MAX_TOOL_NAME_LENGTH) {
      return NextResponse.json({ error: `toolName 必填且不超过 ${MAX_TOOL_NAME_LENGTH} 字符` }, { status: 400 })
    }
    if (!isBoundedToolArgs(args)) {
      return NextResponse.json({
        error: `args 必须是 JSON 对象，且不超过 ${Math.floor(MAX_TOOL_ARGS_BYTES / 1024)}KB`,
      }, { status: 400 })
    }

    const result = await mcpClientManager.callTool(serverId, toolName, (args ?? {}) as Record<string, unknown>)
    return NextResponse.json({ result })
  } catch {
    return NextResponse.json({ error: '调用失败' }, { status: 500 })
  }
}
