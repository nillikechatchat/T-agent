import { NextResponse } from 'next/server'
import { logger } from '@/lib/logger'
import type { NextRequest } from 'next/server'
import { checkAllRuntimes, testRuntime, getRuntimeHelp } from '@/lib/runtime'
import { requireSession } from '@/lib/session-guard'
import { readJsonBody } from '@/lib/json-body'

export const dynamic = 'force-dynamic'

// 列出所有运行时 + 健康检查（支持 ?force=1 强制刷新缓存）
export async function GET(request: NextRequest) {
  const session = await requireSession(request)
  if (!session.ok) return session.response
  const { searchParams } = new URL(request.url)
  const force = searchParams.get('force') === '1'
  const runtimes = await checkAllRuntimes(force)
  // 附带 help 信息
  const enriched = runtimes.map((r) => ({
    ...r,
    help: getRuntimeHelp(r.id),
  }))
  return NextResponse.json({ runtimes: enriched })
}

// POST: 测试某个运行时（执行 ping 测试）
export async function POST(request: NextRequest) {
  try {
    const session = await requireSession(request)
    if (!session.ok) return session.response
    if (session.role !== 'admin') {
      return NextResponse.json({ error: '需要管理员权限' }, { status: 403 })
    }
    const parsed = await readJsonBody<{ type?: unknown }>(request)
    if (!parsed.ok) return parsed.response
    const { type } = parsed.body
    if (!type || typeof type !== 'string' || type.length > 64) {
      return NextResponse.json({ error: '缺少 type 参数' }, { status: 400 })
    }
    const result = await testRuntime(type as any)
    return NextResponse.json(result)
  } catch (e) {
    logger.error('获取运行时信息失败', { error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '获取运行时信息失败' }, { status: 500 })
  }
}
