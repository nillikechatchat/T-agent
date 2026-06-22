import { NextResponse } from 'next/server'
import { listRuntimes, checkAllRuntimes, testRuntime, getRuntimeHelp } from '@/lib/runtime'

export const dynamic = 'force-dynamic'

// 列出所有运行时 + 健康检查（支持 ?force=1 强制刷新缓存）
export async function GET(request: Request) {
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
export async function POST(request: Request) {
  try {
    const { type } = await request.json()
    if (!type || typeof type !== 'string') {
      return NextResponse.json({ error: '缺少 type 参数' }, { status: 400 })
    }
    const result = await testRuntime(type as any)
    return NextResponse.json(result)
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
