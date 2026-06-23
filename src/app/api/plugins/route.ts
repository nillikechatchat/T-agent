import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { getAvailablePlugins, searchPlugins, installPlugin, uninstallPlugin, getPluginsByType } from '@/lib/plugin-market'

export const dynamic = 'force-dynamic'

// GET /api/plugins — 获取插件列表（支持搜索和类型筛选）
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const { searchParams } = new URL(req.url)
  const query = searchParams.get('q')
  const type = searchParams.get('type')

  let plugins
  if (query) {
    plugins = await searchPlugins(query)
  } else if (type) {
    plugins = await getPluginsByType(type as never)
  } else {
    plugins = await getAvailablePlugins()
  }

  return NextResponse.json({ plugins })
}

// POST /api/plugins — 安装插件
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const body = await req.json()
  const { pluginId, agentId, action } = body

  if (!pluginId) {
    return NextResponse.json({ error: 'pluginId 必填' }, { status: 400 })
  }

  if (action === 'uninstall') {
    const result = await uninstallPlugin(pluginId)
    return NextResponse.json(result, { status: result.success ? 200 : 400 })
  }

  const result = await installPlugin(pluginId, agentId)
  return NextResponse.json(result, { status: result.success ? 200 : 400 })
}
