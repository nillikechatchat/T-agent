import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { DEFAULT_SYSTEM_PROMPTS, AGENT_TYPES } from '@/lib/agents'
import { requireSession } from '@/lib/session-guard'
import { getDefaultModel } from '@/lib/llm'

export const dynamic = 'force-dynamic'

// 默认智能体模板（7 个，覆盖所有类型）
const DEFAULT_AGENTS = [
  { name: 'Atlas', description: '全能型智能助手，擅长日常问答、任务规划和信息整理', type: 'assistant', temperature: 0.7 },
  { name: 'Scholar', description: 'AI 领域研究员，专注前沿技术调研、论文解读和知识图谱构建', type: 'researcher', temperature: 0.3 },
  { name: 'Forge', description: '资深全栈工程师，精通代码编写、审查、重构和架构设计', type: 'coder', temperature: 0.2 },
  { name: 'Insight', description: '数据分析师，擅长数据洞察、趋势分析和可视化报告', type: 'analyst', temperature: 0.5 },
  { name: 'Muse', description: '创意设计师，专注品牌文案、内容创作和创意策划', type: 'creative', temperature: 0.9 },
  { name: 'Nexus', description: '多智能体协调器，负责任务拆解、分发和跨智能体协作', type: 'coordinator', temperature: 0.4 },
  { name: 'Hermes', description: '主管智能体，具备记忆系统、任务追踪和全局协调能力', type: 'supervisor', temperature: 0.4 },
]

// 确保默认智能体存在（数据库为空时自动初始化）
async function ensureDefaultAgents() {
  const count = await db.agent.count()
  if (count > 0) return

  // 获取全局默认模型，失败时回退到 'glm-4.6'
  let defaultModel = FALLBACK_MODEL
  try {
    const modelConfig = await getDefaultModel()
    if (modelConfig?.model) {
      defaultModel = modelConfig.model
    }
  } catch {
    // 获取默认模型失败，使用回退值
  }

  await db.agent.createMany({
    data: DEFAULT_AGENTS.map((a) => ({
      name: a.name,
      description: a.description,
      type: a.type,
      systemPrompt: DEFAULT_SYSTEM_PROMPTS[a.type as keyof typeof DEFAULT_SYSTEM_PROMPTS] || '你是一个智能助手。',
      model: defaultModel,
      temperature: a.temperature,
      runtime: 'built-in',
      runtimeConfig: '{}',
      capabilities: '',
      tags: '',
      status: 'active',
      successRate: 95.0,
      totalRuns: 0,
    })),
  })
}

export async function GET(req: NextRequest) {
  // 鉴权
  const session = await requireSession(req)
  if (!session.ok) return session.response

  // 数据库为空时自动初始化默认智能体
  await ensureDefaultAgents()

  // admin 可见所有，普通用户只能看自己的 + 系统默认的（createdBy 为空字符串）
  const where = session.role === 'admin'
    ? {}
    : { OR: [{ createdBy: session.userId }, { createdBy: '' }] }

  const agents = await db.agent.findMany({
    where,
    orderBy: { createdAt: 'asc' },
    include: { _count: { select: { tasks: true, conversations: true } } },
  })
  return NextResponse.json({ agents })
}

export async function POST(req: NextRequest) {
  // 鉴权
  const session = await requireSession(req)
  if (!session.ok) return session.response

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
        model: model || FALLBACK_MODEL,
        temperature: typeof temperature === 'number' ? temperature : 0.7,
        runtime: runtime || 'built-in',
        runtimeConfig: runtimeConfig ? (typeof runtimeConfig === 'string' ? runtimeConfig : JSON.stringify(runtimeConfig)) : '{}',
        capabilities: capabilities || '',
        tags: tags || '',
        status: 'active',
        successRate: 95.0,
        totalRuns: 0,
        createdBy: session.userId,
      },
    })
    return NextResponse.json({ agent })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
