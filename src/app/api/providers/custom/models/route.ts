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
  // 若已配置可用模型，附带智能路由负载均衡虚拟模型选项
  const smartRoutes =
    models.length > 0
      ? [
          {
            id: 'route:auto',
            name: '⚡ 智能路由（自动负载均衡 & 故障转移）',
            providerId: 'smart-router',
            providerName: 'MoonBit 智能路由池',
            baseUrl: 'internal://smart-router',
          },
          {
            id: 'route:code',
            name: '⚡ 智能路由 · 代码研发池',
            providerId: 'smart-router',
            providerName: 'MoonBit 智能路由池',
            baseUrl: 'internal://smart-router/code',
          },
          {
            id: 'route:research',
            name: '⚡ 智能路由 · 深度调研池',
            providerId: 'smart-router',
            providerName: 'MoonBit 智能路由池',
            baseUrl: 'internal://smart-router/research',
          },
        ]
      : []
  return NextResponse.json({ providers, models: [...smartRoutes, ...models] })
}
