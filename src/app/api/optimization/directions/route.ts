import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { matchOptimizationDirections, OPTIMIZATION_DIRECTIONS, getOptimizationDirection } from '@/lib/agents'
import { requireSession } from '@/lib/session-guard'
import { requireAgentAccess } from '@/lib/agent-access'

export const dynamic = 'force-dynamic'

// 智能体优化方向分析：
// 从资讯/论文中提取优化方向，结合智能体记忆生成个性化优化建议
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const url = new URL(req.url)
  const agentId = url.searchParams.get('agentId')
  if (agentId && !await requireAgentAccess(agentId, session)) {
    return NextResponse.json({ error: '无权访问该智能体的优化建议' }, { status: 403 })
  }

  // 1. 从资讯+论文中提取优化方向
  const [news, papers] = await Promise.all([
    db.newsArticle.findMany({ orderBy: { fetchedAt: 'desc' }, take: 30 }),
    db.paper.findMany({ orderBy: { fetchedAt: 'desc' }, take: 20 }),
  ])

  const directionMap = new Map<string, {
    direction: string
    label: string
    color: string
    description: string
    techniques: readonly string[]
    articles: Array<{ title: string; url: string; source: string; snippet: string }>
    papers: Array<{ title: string; url: string; authors: string; tags: string }>
    count: number
  }>()

  for (const d of OPTIMIZATION_DIRECTIONS) {
    directionMap.set(d.key, {
      direction: d.key,
      label: d.label,
      color: d.color,
      description: d.description,
      techniques: d.techniques,
      articles: [],
      papers: [],
      count: 0,
    })
  }

  // 匹配资讯
  for (const n of news) {
    const text = `${n.title} ${n.snippet}`
    const matched = matchOptimizationDirections(text)
    for (const key of matched) {
      const entry = directionMap.get(key)!
      if (entry.articles.length < 5) {
        entry.articles.push({ title: n.title, url: n.url, source: n.source, snippet: n.snippet })
      }
      entry.count++
    }
  }

  // 匹配论文
  for (const p of papers) {
    const text = `${p.title} ${p.abstract} ${p.tags}`
    const matched = matchOptimizationDirections(text)
    for (const key of matched) {
      const entry = directionMap.get(key)!
      if (entry.papers.length < 5) {
        entry.papers.push({ title: p.title, url: p.url, authors: p.authors, tags: p.tags })
      }
      entry.count++
    }
  }

  let directions = Array.from(directionMap.values()).sort((a, b) => b.count - a.count)

  // 2. 如果指定了 agentId，结合记忆生成个性化建议
  let agentAdvice: Array<{
    direction: string
    label: string
    advice: string
    memoryBased: boolean
  }> = []

  if (agentId) {
    // 保留 db.memory.findMany：localRuntime.memory.list 不支持 importance>=0.5 过滤、
    // 多字段排序（importance desc, lastAccessed desc）与字段 select，改用会改变个性化建议的分析语义
    const memories = await db.memory.findMany({
      where: { agentId, importance: { gte: 0.5 } },
      orderBy: [{ importance: 'desc' }, { lastAccessed: 'desc' }],
      take: 20,
      select: { type: true, category: true, content: true, tags: true, importance: true },
    })

    const dreams = await db.dream.findMany({
      where: { agentId, status: 'completed' },
      orderBy: { createdAt: 'desc' },
      take: 3,
      select: { summary: true, outputInsights: true },
    })

    // 基于记忆分析优化建议
    const memoryText = memories.map((m) => m.content).join(' ')
    const dreamInsights = dreams.flatMap((d) => {
      try { return JSON.parse(d.outputInsights || '[]') as string[] } catch { return [] }
    })

    // 匹配记忆中的优化方向
    const memDirections = matchOptimizationDirections(memoryText)

    // 为每个方向生成建议
    for (const d of directions) {
      const hasMemoryMatch = memDirections.includes(d.direction)
      const relatedMemories = memories.filter((m) => {
        const text = `${m.content} ${m.tags}`
        return matchOptimizationDirections(text).includes(d.direction)
      })

      let advice = ''
      if (d.direction === 'memory') {
        const shortTerm = memories.filter((m) => m.type === 'short_term').length
        const longTerm = memories.filter((m) => m.type === 'long_term').length
        advice = `当前 ${longTerm} 条长期记忆、${shortTerm} 条短期记忆。${shortTerm > longTerm ? '短期记忆较多，建议触发做梦整理。' : '记忆结构健康。'} 可尝试：${d.techniques.slice(0, 2).join('、')}`
      } else if (d.direction === 'self-improvement') {
        advice = dreamInsights.length > 0
          ? `做梦已生成 ${dreamInsights.length} 条洞察。最近洞察：${dreamInsights[0]?.slice(0, 80) || '无'}。建议继续定期做梦，强化自我改进循环。`
          : '尚未触发做梦。建议定期触发做梦模块，让智能体在离线时整理记忆、生成洞察、强化重要记忆。'
      } else if (d.direction === 'reasoning') {
        advice = `可引入 ${d.techniques.slice(0, 2).join('、')} 提升推理能力。在系统提示词中加入"请逐步推理"可激活 Chain-of-Thought。`
      } else if (d.direction === 'tool-use') {
        advice = `可接入 MCP 协议扩展工具能力，或在工作流中编排多智能体协作完成复杂工具调用任务。`
      } else if (d.direction === 'multi-agent') {
        advice = `可通过工作流编排多个智能体协作。当前记忆中有 ${relatedMemories.length} 条相关记忆，可用于协调决策。`
      } else if (d.direction === 'alignment') {
        advice = `建议在系统提示词中加入安全约束，定期审查记忆中的偏好是否与安全策略一致。`
      }

      if (advice) {
        agentAdvice.push({
          direction: d.direction,
          label: d.label,
          advice,
          memoryBased: hasMemoryMatch || relatedMemories.length > 0,
        })
      }
    }
  }

  return NextResponse.json({
    directions,
    agentAdvice: agentId ? agentAdvice : undefined,
    summary: {
      totalArticles: news.length,
      totalPapers: papers.length,
      totalDirections: directions.length,
      topDirection: directions[0]?.direction || null,
    },
  })
}
