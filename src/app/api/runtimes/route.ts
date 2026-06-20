import { NextResponse } from 'next/server'
import { listRuntimes, checkAllRuntimes } from '@/lib/runtime'

export const dynamic = 'force-dynamic'

// 列出所有运行时 + 健康检查
export async function GET() {
  const runtimes = await checkAllRuntimes()
  return NextResponse.json({ runtimes })
}
