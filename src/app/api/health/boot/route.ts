import { NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

// GET /api/health/boot — 暂存构建启动校验端点
// 位于公开的 /api/health 前缀下，只依赖 Next.js 运行时本身，不访问数据库，
// 用于在线升级时验证新构建能否启动并响应路由。
export async function GET() {
  return NextResponse.json({
    ok: true,
    timestamp: new Date().toISOString(),
  })
}
