import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { getAvailablePlugins, installPlugin, uninstallPlugin } from '@/lib/plugin-market'

export const dynamic = 'force-dynamic'

// GET /api/plugins — 列出所有可用插件
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  try {
    const plugins = await getAvailablePlugins()
    return NextResponse.json({ plugins })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}

// POST /api/plugins — 安装或卸载插件
// body: { action: 'install' | 'uninstall', pluginId: string }
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  // 仅 admin 可安装/卸载插件
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '仅管理员可管理插件' }, { status: 403 })
  }
  try {
    const body = await req.json()
    const { action, pluginId } = body
    if (!pluginId || !action) {
      return NextResponse.json({ error: 'pluginId 和 action 必填' }, { status: 400 })
    }
    if (action === 'install') {
      const result = await installPlugin(pluginId)
      return NextResponse.json({ success: true, result })
    } else if (action === 'uninstall') {
      const result = await uninstallPlugin(pluginId)
      return NextResponse.json({ success: true, result })
    }
    return NextResponse.json({ error: 'action 必须是 install 或 uninstall' }, { status: 400 })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
