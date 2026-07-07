import { NextRequest, NextResponse } from 'next/server'
import { localRuntime, type DreamType } from '@/lib/local-runtime'
import { getDefaultModel } from '@/lib/llm'
import { requireSession } from '@/lib/session-guard'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

// 列出做梦记录
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(_req)
  if (!session.ok) return session.response

  const { id } = await params
  const dreams = await localRuntime.dream.list(id)
  return NextResponse.json({ dreams })
}

// 触发做梦
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const { id } = await params
  const body = await req.json().catch(() => ({}))
  const type = (body.type || 'consolidation') as DreamType

  // 优先使用请求指定的模型，否则获取全局默认模型
  let model = body.model
  if (!model) {
    const defaultModel = await getDefaultModel()
    model = defaultModel?.model
  }

  if (!model) {
    return NextResponse.json({ error: '未配置任何可用的模型，请先在设置中配置模型服务商' }, { status: 400 })
  }

  try {
    // pre_dream Hook：梦境前置安全检查
    try {
      const { runHooks } = await import('@/lib/agent-hooks')
      const hookResult = await runHooks('pre_dream', {
        agentId: id,
        agentName: '',
        agentType: '',
        dreamTopic: body.topic || '',
      })
      if (!hookResult.allowed) {
        return NextResponse.json(
          { error: hookResult.reason || '梦境被安全策略拦截' },
          { status: 400 }
        )
      }
    } catch (e) {
      // Hook 执行失败不阻塞主流程
      console.error('[dreams API] pre_dream Hook 执行失败:', e)
    }

    const result = await localRuntime.dream.dream(id, { type, model })
    return NextResponse.json(result, { status: 201 })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
