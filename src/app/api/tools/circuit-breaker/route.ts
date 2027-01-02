import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { getToolCircuitBreakerStatus, listBuiltinTools } from '@/lib/tools'

export const dynamic = 'force-dynamic'

// 查询工具熔断状态（运维监控用）
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '仅管理员可查看工具熔断状态' }, { status: 403 })
  }

  const breakers = getToolCircuitBreakerStatus()
  const allTools = listBuiltinTools()

  // 合并：所有已注册工具 + 当前熔断状态
  const status = allTools.map((t) => {
    const cb = breakers.find((b) => b.tool === t.name)
    return {
      tool: t.name,
      category: t.category,
      description: t.description,
      failures: cb?.failures ?? 0,
      tripped: cb?.tripped ?? false,
      remainSec: cb?.remainSec ?? 0,
    }
  })

  return NextResponse.json({
    tools: status,
    trippedCount: status.filter((s) => s.tripped).length,
    totalTools: status.length,
  })
}
