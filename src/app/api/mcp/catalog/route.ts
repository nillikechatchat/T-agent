import { NextRequest, NextResponse } from 'next/server'
import { logger } from '@/lib/logger'
import { requireSession } from '@/lib/session-guard'
import {
  getAllMcpServers,
  getMcpServersByCategory,
  searchMcpServers,
  getActiveMcpServers,
  MCP_STATS,
  MCP_CATEGORY_LABELS,
  type McpCategory,
} from '@/lib/mcp-catalog'

const MAX_MCP_CATALOG_QUERY_LENGTH = 120

export const dynamic = 'force-dynamic'

// GET /api/mcp/catalog — 返回 MCP 服务器预置目录
// 查询参数：
//   ?category=<category>  按分类筛选
//   ?q=<keyword>          关键词搜索
//   ?active=true          仅返回 active 状态的服务器
//   ?stats=true           仅返回统计数据
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '仅管理员可查看 MCP 目录' }, { status: 403 })
  }

  try {
    const { searchParams } = new URL(req.url)
    const category = searchParams.get('category') as McpCategory | null
    const rawQ = searchParams.get('q')
    const q = rawQ ? rawQ.trim().slice(0, MAX_MCP_CATALOG_QUERY_LENGTH) : null
    const onlyActive = searchParams.get('active') === 'true'
    const onlyStats = searchParams.get('stats') === 'true'

    // 仅返回统计数据
    if (onlyStats) {
      return NextResponse.json({ stats: MCP_STATS, categories: MCP_CATEGORY_LABELS })
    }

    let servers
    if (q) {
      servers = searchMcpServers(q)
    } else if (category && MCP_CATEGORY_LABELS[category]) {
      servers = getMcpServersByCategory(category)
    } else if (onlyActive) {
      servers = getActiveMcpServers()
    } else {
      servers = getAllMcpServers()
    }

    return NextResponse.json({
      servers,
      total: servers.length,
      categories: MCP_CATEGORY_LABELS,
      stats: MCP_STATS,
    })
  } catch (e) {
    logger.error('获取工具目录失败', { error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '获取工具目录失败' }, { status: 500 })
  }
}
