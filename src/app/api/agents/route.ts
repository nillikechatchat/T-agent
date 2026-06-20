import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { DEFAULT_SYSTEM_PROMPTS } from '@/lib/agents'

export const dynamic = 'force-dynamic'

export async function GET() {
  const agents = await db.agent.findMany({
    orderBy: { createdAt: 'asc' },
    include: { _count: { select: { tasks: true, conversations: true } } },
  })
  return NextResponse.json({ agents })
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const { name, description, type = 'assistant', systemPrompt, temperature, capabilities, tags, model, runtime, runtimeConfig } = body

    if (!name || !description) {
      return NextResponse.json({ error: 'name 和 description 必填' }, { status: 400 })
    }

    const agent = await db.agent.create({
      data: {
        name,
        description,
        type,
        systemPrompt: systemPrompt || DEFAULT_SYSTEM_PROMPTS[type as keyof typeof DEFAULT_SYSTEM_PROMPTS] || '你是一个智能助手。',
        model: model || 'glm-4.6',
        temperature: typeof temperature === 'number' ? temperature : 0.7,
        runtime: runtime || 'built-in',
        runtimeConfig: runtimeConfig ? (typeof runtimeConfig === 'string' ? runtimeConfig : JSON.stringify(runtimeConfig)) : '{}',
        capabilities: capabilities || '',
        tags: tags || '',
        status: 'active',
        successRate: 95.0,
        totalRuns: 0,
      },
    })
    return NextResponse.json({ agent })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
