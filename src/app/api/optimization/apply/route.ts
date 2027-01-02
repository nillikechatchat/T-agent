import { NextRequest, NextResponse } from 'next/server'
import { logger } from '@/lib/logger'
import { requireSession } from '@/lib/session-guard'
import { db } from '@/lib/db'
import { OPTIMIZATION_DIRECTIONS } from '@/lib/agents'
import { readFile, writeFile } from '@/lib/workspace'
import { resolveModel, chatCompletion } from '@/lib/llm'
import { enforceUsageQuota } from '@/lib/quota-response'
import { requireAgentWriteAccess } from '@/lib/agent-access'
import { readJsonBody } from '@/lib/json-body'

export const dynamic = 'force-dynamic'

// POST /api/optimization/apply — 根据优化方向对智能体进行改造
// 接收 { agentId, directions: string[] }
// 返回 { applied: Array<{ direction, action, result }> }
// 优化方式：读取 personality.md/rules.md 现有内容 → 调用默认模型 LLM 改进 → 覆盖写入
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const quotaGate = await enforceUsageQuota(session)
    if (!quotaGate.ok) return quotaGate.response
    const parsed = await readJsonBody<{ agentId?: unknown; directions?: unknown }>(req)
    if (!parsed.ok) return parsed.response
    const { agentId, directions } = parsed.body
    if (typeof agentId !== 'string' || !agentId.trim() ||
      !Array.isArray(directions) || directions.length === 0 || directions.length > 20 ||
      !directions.every((dir) => typeof dir === 'string')) {
      return NextResponse.json({ error: 'agentId 和 directions 必填' }, { status: 400 })
    }
    if (!await requireAgentWriteAccess(agentId, session)) {
      return NextResponse.json({ error: '无权操作该智能体' }, { status: 403 })
    }

    const agent = await db.agent.findUnique({ where: { id: agentId } })
    if (!agent) {
      return NextResponse.json({ error: '智能体不存在' }, { status: 404 })
    }

    const applied: Array<{ direction: string; action: string; result: string }> = []

    // 构建优化提示词
    const optimizationPrompts: string[] = []
    for (const dir of directions) {
      // OPTIMIZATION_DIRECTIONS 使用 key 字段标识方向
      const dirMeta = OPTIMIZATION_DIRECTIONS.find((d) => d.key === dir)
      if (!dirMeta) continue

      const prompt = `## 优化方向：${dirMeta.label}\n${dirMeta.description}\n建议技术：${dirMeta.techniques.join('、')}`
      optimizationPrompts.push(prompt)
      applied.push({
        direction: dir,
        action: '通过 LLM 改进人格/规则文件',
        result: `已按 ${dirMeta.label} 方向改进 personality.md / rules.md`,
      })
    }

    if (optimizationPrompts.length === 0) {
      return NextResponse.json({ error: '未匹配到有效的优化方向' }, { status: 400 })
    }

    // 1. 读取现有 personality.md 和 rules.md（文件可能不存在，容错处理）
    let personalityContent = ''
    let rulesContent = ''
    try {
      personalityContent = (await readFile(agentId, 'personality.md')) || ''
    } catch {}
    try {
      rulesContent = (await readFile(agentId, 'rules.md')) || ''
    } catch {}

    // 2. 调用默认模型改进 md（覆盖写入，不追加）
    const model = await resolveModel(agent.model)
    const directionsText = optimizationPrompts.join('\n\n')

    // 改进 personality.md
    if (personalityContent) {
      const result = await chatCompletion(
        [
          { role: 'system', content: '你是一个人格优化专家。根据优化方向，改进以下人格描述。输出改进后的完整内容（不要追加，直接输出改进后的完整版本）：' },
          { role: 'user', content: `## 优化方向\n${directionsText}\n\n## 当前人格描述\n${personalityContent}` },
        ],
        { model, temperature: 0.3 }
      )
      if (result.content) {
        await writeFile(agentId, 'personality.md', result.content)
      }
    }

    // 改进 rules.md
    if (rulesContent) {
      const result = await chatCompletion(
        [
          { role: 'system', content: '你是一个规则优化专家。根据优化方向，改进以下规则描述。输出改进后的完整内容（不要追加，直接输出改进后的完整版本）：' },
          { role: 'user', content: `## 优化方向\n${directionsText}\n\n## 当前规则\n${rulesContent}` },
        ],
        { model, temperature: 0.3 }
      )
      if (result.content) {
        await writeFile(agentId, 'rules.md', result.content)
      }
    }

    // 3. 同时更新 systemPrompt（移除旧的优化方向段落，写入新的优化方向指导）
    const baseSystemPrompt = (agent.systemPrompt || '').replace(
      /\n\n# 优化方向指导[\s\S]*$/,
      ''
    ).trimEnd()
    const optimizationSection = `\n\n# 优化方向指导\n${directionsText}`
    const newSystemPrompt = baseSystemPrompt + optimizationSection

    await db.agent.update({
      where: { id: agentId },
      data: { systemPrompt: newSystemPrompt },
    })

    return NextResponse.json({ applied, message: `已应用 ${applied.length} 个优化方向` })
  } catch (e) {
    logger.error('应用优化建议失败', { error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '应用优化建议失败' }, { status: 500 })
  }
}
