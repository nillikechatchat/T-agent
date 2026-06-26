import { db } from '../src/lib/db'
import { AGENT_TYPES, DEFAULT_SYSTEM_PROMPTS } from '../src/lib/agents'
import { FALLBACK_MODEL } from '../src/lib/constants'

async function seed() {
  const existing = await db.agent.count()
  if (existing > 0) {
    console.log(`Already ${existing} agents, skipping seed.`)
    return
  }

  const agents = [
    {
      name: 'Atlas',
      description: '全能型智能助手，擅长日常对话、问答与任务规划。',
      type: 'assistant',
      capabilities: '对话,问答,任务规划,翻译',
      tags: '通用,日常,助手',
      temperature: 0.7,
    },
    {
      name: 'Scholar',
      description: '专注AI领域的研究员，联网检索最新论文与动态。',
      type: 'researcher',
      capabilities: '联网检索,论文分析,文献综述,知识合成',
      tags: '研究,论文,检索',
      temperature: 0.3,
    },
    {
      name: 'Forge',
      description: '资深全栈工程师，精通Next.js、TypeScript与系统设计。',
      type: 'coder',
      capabilities: '代码生成,Code Review,调试,架构设计',
      tags: '编程,全栈,TypeScript',
      temperature: 0.2,
    },
    {
      name: 'Insight',
      description: '数据分析师，从数据中提取洞察并给出可执行建议。',
      type: 'analyst',
      capabilities: '数据分析,可视化,洞察提取,报告生成',
      tags: '数据,分析,BI',
      temperature: 0.5,
    },
    {
      name: 'Muse',
      description: '创意设计师，擅长文案撰写与创意构思。',
      type: 'creative',
      capabilities: '文案,创意,品牌,故事',
      tags: '创意,文案,设计',
      temperature: 0.9,
    },
    {
      name: 'Nexus',
      description: '多智能体协调器，分解复杂任务并调度子智能体。',
      type: 'coordinator',
      capabilities: '任务分解,智能体调度,结果汇总,工作流',
      tags: '协调,多智能体,工作流',
      temperature: 0.4,
    },
    {
      name: 'Hermes',
      description: '主管智能体，具备记忆与全局视角，协调调度多个智能体完成复杂任务，持续追踪进度。',
      type: 'supervisor',
      capabilities: '记忆,任务追踪,全局协调,主动追问,多智能体调度',
      tags: '主管,记忆,协调,Hermes',
      temperature: 0.4,
    },
  ]

  for (const a of agents) {
    const info = AGENT_TYPES.find((t) => t.type === a.type)!
    await db.agent.create({
      data: {
        name: a.name,
        description: a.description,
        type: a.type,
        systemPrompt: DEFAULT_SYSTEM_PROMPTS[a.type as keyof typeof DEFAULT_SYSTEM_PROMPTS],
        model: FALLBACK_MODEL,
        temperature: a.temperature,
        status: 'active',
        avatar: '',
        capabilities: a.capabilities,
        tags: a.tags,
        successRate: 90 + Math.random() * 9,
        totalRuns: Math.floor(Math.random() * 500) + 50,
      },
    })
    console.log(`Seeded agent: ${a.name} (${info.label})`)
  }

  // Seed some tasks
  const atlas = await db.agent.findFirst({ where: { name: 'Atlas' } })
  const scholar = await db.agent.findFirst({ where: { name: 'Scholar' } })
  const forge = await db.agent.findFirst({ where: { name: 'Forge' } })

  if (atlas && scholar && forge) {
    await db.task.createMany({
      data: [
        {
          agentId: scholar.id,
          title: '调研2025年多智能体系统最新进展',
          description: '检索arxiv与各大实验室博客，整理多智能体协作机制的最新论文与突破。',
          status: 'in_progress',
          priority: 'high',
          progress: 65,
        },
        {
          agentId: forge.id,
          title: '重构智能体调度模块',
          description: '将调度逻辑从单文件拆分为模块化结构，并补充单元测试。',
          status: 'pending',
          priority: 'medium',
          progress: 0,
        },
        {
          agentId: atlas.id,
          title: '生成本周运营周报',
          description: '汇总平台数据，生成本周运营周报草稿。',
          status: 'completed',
          priority: 'low',
          progress: 100,
          result: '已完成，周报已生成。',
        },
        {
          agentId: scholar.id,
          title: '分析工具增强型LLM综述',
          description: '阅读并总结近期关于Tool Use & Reasoning的综述论文。',
          status: 'pending',
          priority: 'medium',
          progress: 0,
        },
      ],
    })
    console.log('Seeded tasks.')
  }

  // Seed some agent runs for analytics
  const allAgents = await db.agent.findMany()
  const now = Date.now()
  const models = [FALLBACK_MODEL, 'glm-4.5', 'glm-4-flash', 'glm-4-plus', 'glm-4-air']
  const runs: Array<{ agentId: string; status: string; tokensUsed: number; duration: number; model: string; createdAt: Date }> = []
  for (let d = 13; d >= 0; d--) {
    const day = new Date(now - d * 24 * 60 * 60 * 1000)
    const count = 8 + Math.floor(Math.random() * 12)
    for (let i = 0; i < count; i++) {
      const agent = allAgents[Math.floor(Math.random() * allAgents.length)]
      runs.push({
        agentId: agent.id,
        status: Math.random() > 0.12 ? 'success' : 'failed',
        tokensUsed: 300 + Math.floor(Math.random() * 1800),
        duration: 800 + Math.floor(Math.random() * 4200),
        model: models[Math.floor(Math.random() * models.length)],
        createdAt: new Date(day.getTime() + Math.floor(Math.random() * 86400000)),
      })
    }
  }
  await db.agentRun.createMany({ data: runs })
  console.log(`Seeded ${runs.length} agent runs.`)

  console.log('Seed complete.')
}

seed()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(async () => {
    await db.$disconnect()
  })
