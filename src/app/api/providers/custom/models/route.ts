import { NextRequest, NextResponse } from 'next/server'
import { getCustomProviderModels } from '@/lib/llm'
import { requireSession } from '@/lib/session-guard'

export const dynamic = 'force-dynamic'

// GET /api/providers/custom/models — 返回所有已配置的自定义服务商及其模型
// 前端用于在智能体编辑表单的模型选择器中展示自定义模型
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const providers = await getCustomProviderModels()
  // 转为扁平模型列表，model id 格式：custom:{providerId}:{modelId}
  const models = providers.flatMap((p) =>
    p.models.map((m) => ({
      id: `custom:${p.providerId}:${m.id}`,
      name: m.name,
      providerId: p.providerId,
      providerName: p.providerName,
      baseUrl: p.baseUrl,
    }))
  )
  return NextResponse.json({ providers, models })
}
