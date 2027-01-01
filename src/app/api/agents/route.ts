import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { DEFAULT_SYSTEM_PROMPTS, AGENT_TYPES } from '@/lib/agents'
import { requireSession } from '@/lib/session-guard'
import { getDefaultModel, resolveModel } from '@/lib/llm'
import { FALLBACK_MODEL } from '@/lib/constants'
import { readJsonBody } from '@/lib/json-body'

export const dynamic = 'force-dynamic'

// 默认智能体模板（10 个，覆盖所有类型，含 Personal Agent、pi-agent 与 AI 捕手）
const DEFAULT_AGENTS = [
  { name: 'Atlas', description: '全能型智能助手，擅长日常问答、任务规划和信息整理', type: 'assistant', temperature: 0.7 },
  { name: 'Scholar', description: 'AI 领域研究员，专注前沿技术调研、论文解读和知识图谱构建', type: 'researcher', temperature: 0.3 },
  { name: 'Forge', description: '资深全栈工程师，精通代码编写、审查、重构和架构设计', type: 'coder', temperature: 0.2 },
  { name: 'Insight', description: '数据分析师，擅长数据洞察、趋势分析和可视化报告', type: 'analyst', temperature: 0.5 },
  { name: 'Muse', description: '创意设计师，专注品牌文案、内容创作和创意策划', type: 'creative', temperature: 0.9 },
  { name: 'Nexus', description: '多智能体协调器，负责任务拆解、分发和跨智能体协作', type: 'coordinator', temperature: 0.4 },
  { name: 'Hermes', description: '主管智能体，具备记忆系统、任务追踪和全局协调能力', type: 'supervisor', temperature: 0.4 },
  { name: 'Nova', description: '长期 Personal Agent，维护用户偏好、每日简报、主动提醒与任务跟进', type: 'personal', temperature: 0.5 },
  { name: 'Pi', description: '自我进化型智能体，携带达尔文/女娲技能，持续迭代人格与规则', type: 'pi', temperature: 0.6 },
  { name: 'AI捕手', description: '每日追踪 AI 前沿资讯与 arxiv 论文，生成深度日报并沉淀到知识库 AI进化论', type: 'hunter', temperature: 0.4 },
]

// pi-agent 默认携带的核心技能
const PI_DEFAULT_SKILLS = ['darwin', 'nuwa']

// AI捕手默认携带的核心技能
const HUNTER_DEFAULT_SKILLS = ['aihot']

// 确保默认智能体存在（数据库为空时自动初始化）
async function ensureDefaultAgents() {
  const count = await db.agent.count()
  if (count > 0) return

  // 获取全局默认模型，失败时回退到 FALLBACK_MODEL
  let defaultModel = FALLBACK_MODEL
  try {
    const modelConfig = await getDefaultModel()
    if (modelConfig?.model) {
      defaultModel = modelConfig.model
    }
  } catch {
    // 获取默认模型失败，使用回退值
  }

  // 先创建所有默认智能体
  const createdAgents = await db.$transaction(
    DEFAULT_AGENTS.map((a) =>
      db.agent.create({
        data: {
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
        },
      })
    )
  )

  // 为 pi-agent 绑定达尔文/女娲技能
  const piAgent = createdAgents.find((a) => a.type === 'pi')
  if (piAgent) {
    try {
      // 确保技能存在（若不存在则从目录初始化）
      const { initBuiltinSkills } = await import('@/lib/skills')
      await initBuiltinSkills()

      // 查找 darwin 和 nuwa 技能
      const skills = await db.skill.findMany({
        where: { name: { in: PI_DEFAULT_SKILLS } },
      })

      // 绑定到 pi-agent
      if (skills.length > 0) {
        try {
          await db.agentSkill.createMany({
            data: skills.map((s) => ({
              agentId: piAgent.id,
              skillId: s.id,
              enabled: true,
            })),
          })
        } catch {
          // 已存在则忽略唯一约束冲突
        }
      }
    } catch (e) {
      console.error('为 pi-agent 绑定技能失败:', e)
    }
  }

  // 为 AI捕手 绑定 aihot 技能
  const hunterAgent = createdAgents.find((a) => a.type === 'hunter')
  if (hunterAgent) {
    try {
      const { initBuiltinSkills } = await import('@/lib/skills')
      await initBuiltinSkills()

      const skills = await db.skill.findMany({
        where: { name: { in: HUNTER_DEFAULT_SKILLS } },
      })

      if (skills.length > 0) {
        try {
          await db.agentSkill.createMany({
            data: skills.map((s) => ({
              agentId: hunterAgent.id,
              skillId: s.id,
              enabled: true,
            })),
          })
        } catch {
          // 已存在则忽略唯一约束冲突
        }
      }
    } catch (e) {
      console.error('为 AI捕手 绑定技能失败:', e)
    }
  }

  // 为 AI捕手 创建每日 08:00 定时日报任务（幂等，已存在则跳过）
  if (hunterAgent) {
    try {
      const existingTask = await db.task.findFirst({
        where: { agentId: hunterAgent.id, scheduleEnabled: true },
      })
      if (!existingTask) {
        // 计算下次执行时间：明天 08:00
        const nextRunAt = new Date()
        nextRunAt.setDate(nextRunAt.getDate() + 1)
        nextRunAt.setHours(8, 0, 0, 0)

        await db.task.create({
          data: {
            agentId: hunterAgent.id,
            title: '每日 AI 资讯日报',
            description: 'AI捕手每天 08:00 自动抓取 aihot 资讯与 arxiv 论文，生成深度日报并写入知识库 AI进化论',
            status: 'pending',
            priority: 'medium',
            scheduleType: 'daily',
            scheduleEnabled: true,
            nextRunAt,
            runCount: 0,
            prompt: `请执行今日 AI 资讯日报任务：

1. 通过 aihot skill 获取今天的 AI 圈精选动态（模型发布、产品发布、行业动态、论文研究、技巧与观点）
2. 通过 web_fetch 抓取 arxiv.org 上 cs.AI 和 cs.CL 分类的最新论文
3. 对每条资讯进行深度分析（背景、影响、趋势意义）
4. 生成结构化 Markdown 日报，包含：今日概览、模型发布/更新、产品发布/更新、行业动态、论文研究、技巧与观点、趋势洞察、参考来源
5. 日报目标 2000-4000 字，每条资讯附原文链接

请现在开始执行。`,
          },
        })
      }
    } catch (e) {
      console.error('为 AI捕手 创建定时任务失败:', e)
    }
  }

  // 为 Personal Agent 创建每日 07:30 晨间简报任务
  const personalAgent = createdAgents.find((a) => a.type === 'personal')
  if (personalAgent) {
    try {
      const existingTask = await db.task.findFirst({
        where: { agentId: personalAgent.id, scheduleEnabled: true, title: '每日个人简报' },
      })
      if (!existingTask) {
        const nextRunAt = new Date()
        nextRunAt.setDate(nextRunAt.getDate() + 1)
        nextRunAt.setHours(7, 30, 0, 0)
        await db.task.create({
          data: {
            agentId: personalAgent.id,
            title: '每日个人简报',
            description: '汇总今日任务、到期提醒、待审批事项和持续任务，给出优先级建议',
            status: 'pending',
            priority: 'medium',
            scheduleType: 'daily',
            scheduleEnabled: true,
            nextRunAt,
            prompt: `请生成今天的个人简报：
1. 先列出已经逾期或今天到期的事项
2. 汇总未来 24 小时的前瞻提醒和待审批操作
3. 检查持续任务进度
4. 结合用户偏好，给出今天最重要的 3 个下一步行动
5. 没有重要事项时明确说明，不要制造紧迫感`,
          },
        })
      }
    } catch (e) {
      console.error('为 Personal Agent 创建每日简报任务失败:', e)
    }
  }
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

  // Agent.successRate 是创建时写死的 95.0 且从未更新，直接下发会让
  // 智能体列表 / 对比页 / 命令面板显示虚构的成功率。
  // 这里按 AgentRun 明细实时计算，与 /api/agents/[id]/stats 口径一致；
  // 无运行记录时返回 null，前端显示「暂无数据」而不是 95%。
  const agentIds = agents.map((a) => a.id)
  const runStats = agentIds.length > 0
    ? await db.agentRun.groupBy({
        by: ['agentId', 'status'],
        where: { agentId: { in: agentIds } },
        _count: { _all: true },
      })
    : []

  const statsByAgent = new Map<string, { total: number; success: number }>()
  for (const row of runStats) {
    const entry = statsByAgent.get(row.agentId) ?? { total: 0, success: 0 }
    entry.total += row._count._all
    if (row.status === 'success') entry.success += row._count._all
    statsByAgent.set(row.agentId, entry)
  }

  return NextResponse.json({
    agents: agents.map((agent) => {
      const stat = statsByAgent.get(agent.id)
      return {
        ...agent,
        totalRuns: stat?.total ?? 0,
        successRate: stat && stat.total > 0
          ? Math.round((stat.success / stat.total) * 1000) / 10
          : null,
      }
    }),
  })
}

export async function POST(req: NextRequest) {
  // 鉴权
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const parsed = await readJsonBody<any>(req)
    if (!parsed.ok) return parsed.response
    const body = parsed.body
    const { name, description, type = 'assistant', systemPrompt, temperature, capabilities, tags, model, runtime, runtimeConfig } = body

    if (!name || !description) {
      return NextResponse.json({ error: 'name 和 description 必填' }, { status: 400 })
    }

    // 模型解析：用户传了就用，没传读平台默认（门禁规则：用 resolveModel 而非 || FALLBACK_MODEL）
    const resolvedModel = await resolveModel(model)

    const agent = await db.agent.create({
      data: {
        name,
        description,
        type,
        systemPrompt: systemPrompt || DEFAULT_SYSTEM_PROMPTS[type as keyof typeof DEFAULT_SYSTEM_PROMPTS] || '你是一个智能助手。',
        model: resolvedModel,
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
