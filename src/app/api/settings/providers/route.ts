import { NextResponse } from 'next/server'
import { isProviderConfigured } from '@/lib/llm'
import type { Provider } from '@/lib/llm'

export const dynamic = 'force-dynamic'

// GET /api/settings/providers — 返回各厂商配置状态
export async function GET() {
  const providers: Provider[] = [
    'zai', 'qwen', 'moonshot', 'ernie', 'spark',
    'minimax', 'baichuan', 'yi', 'hunyuan', 'doubao',
    'deepseek', 'openai', 'anthropic', 'google', 'mistral',
  ]
  const status: Record<string, boolean> = {}
  for (const p of providers) {
    status[p] = await isProviderConfigured(p)
  }
  // ZAI 在当前环境始终可用
  status.zai = true
  return NextResponse.json({ providers: status })
}
