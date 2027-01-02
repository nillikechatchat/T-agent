import { NextRequest, NextResponse } from 'next/server'
import { localRuntime, type DreamType } from '@/lib/local-runtime'
import { getDefaultModel } from '@/lib/llm'
import { requireSession } from '@/lib/session-guard'
import { requireAgentAccess } from '@/lib/agent-access'
import { readJsonBody } from '@/lib/json-body'

const MAX_BODY_BYTES = 64 * 1024

export const dynamic = 'force-dynamic'
export const maxDuration = 120

async function checkAccess(id: string, session: Awaited<ReturnType<typeof requireSession>>) {
  if (!session.ok) return session.response
  const hasAccess = await requireAgentAccess(id, session)
  if (!hasAccess) {
    return NextResponse.json({ error: '无权访问此智能体' }, { status: 403 })
  }
  return null
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(_req)
  const accessError = await checkAccess((await params).id, session)
  if (accessError) return accessError

  const { id } = await params
  const dreams = await localRuntime.dream.list(id)
  return NextResponse.json({ dreams })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  const { id } = await params
  const accessError = await checkAccess(id, session)
  if (accessError) return accessError
  const parsed = await readJsonBody<{ type?: string; model?: string; topic?: string }>(req, MAX_BODY_BYTES)
  if (!parsed.ok) return parsed.response
  const body = parsed.body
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
    console.error('[dreams API] 造梦失败:', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: '造梦失败，请稍后再试' }, { status: 500 })
  }
}
