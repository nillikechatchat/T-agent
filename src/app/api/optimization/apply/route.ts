import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { db } from '@/lib/db'
import { OPTIMIZATION_DIRECTIONS } from '@/lib/agents'

export const dynamic = 'force-dynamic'

// POST /api/optimization/apply — 根据优化方向对智能体进行改造
// 接收 { agentId, directions: string[] }
// 返回 { applied: Array<{ direction, action, result }> }
// 优化方式：将优化方向的指导内容追加到智能体的 systemPrompt
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const { agentId, directions } = await req.json()
    if (!agentId || !Array.isArray(directions) || directions.length === 0) {
      return NextResponse.json({ error: 'agentId 和 directions 必填' }, { status: 400 })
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
        action: '注入优化指导到系统提示词',
        result: `已添加 ${dirMeta.label} 优化方向指导`,
      })
    }

    if (optimizationPrompts.length === 0) {
      return NextResponse.json({ error: '未匹配到有效的优化方向' }, { status: 400 })
    }

    // 将优化提示词追加到智能体的 systemPrompt
    // 去重：先移除旧的「# 优化方向指导」段落，再追加新的，避免多次应用导致膨胀
    const baseSystemPrompt = (agent.systemPrompt || '').replace(
      /\n\n# 优化方向指导[\s\S]*?(?=\n\n# |$)|\n\n# 优化方向指导[\s\S]*$/g,
      ''
    ).trimEnd()
    const optimizationSection = `\n\n# 优化方向指导\n${optimizationPrompts.join('\n\n')}`
    const newSystemPrompt = baseSystemPrompt + optimizationSection

    await db.agent.update({
      where: { id: agentId },
      data: { systemPrompt: newSystemPrompt },
    })

    return NextResponse.json({ applied, message: `已应用 ${applied.length} 个优化方向` })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
