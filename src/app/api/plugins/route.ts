import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { getAvailablePlugins, installPlugin, uninstallPlugin } from '@/lib/plugin-market'
import { logger } from '@/lib/logger'
import { readJsonBody } from '@/lib/json-body'

const MAX_BODY_BYTES = 64 * 1024

export const dynamic = 'force-dynamic'

// GET /api/plugins — 列出所有可用插件
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  try {
    const plugins = await getAvailablePlugins()
    return NextResponse.json({ plugins })
  } catch (e) {
    logger.error('获取插件列表失败', { userId: session.userId, error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '获取插件列表失败' }, { status: 500 })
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
    const parsed = await readJsonBody<{ action?: unknown; pluginId?: unknown }>(req, MAX_BODY_BYTES)
    if (!parsed.ok) return parsed.response
    const body = parsed.body
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: '请求体格式错误' }, { status: 400 })
    }
    const { action, pluginId } = body
    if (typeof pluginId !== 'string' || !pluginId.trim() || typeof action !== 'string') {
      return NextResponse.json({ error: 'pluginId 和 action 必填' }, { status: 400 })
    }
    if (action !== 'install' && action !== 'uninstall') {
      return NextResponse.json({ error: 'action 必须是 install 或 uninstall' }, { status: 400 })
    }
    const normalizedPluginId = pluginId.trim()
    if (normalizedPluginId.length > 120) {
      return NextResponse.json({ error: 'pluginId 过长' }, { status: 400 })
    }
    if (action === 'install') {
      const result = await installPlugin(normalizedPluginId)
      return NextResponse.json({ success: true, result })
    }
    const result = await uninstallPlugin(normalizedPluginId)
      return NextResponse.json({ success: true, result })
  } catch {
    return NextResponse.json({ error: '插件操作失败' }, { status: 500 })
  }
}
