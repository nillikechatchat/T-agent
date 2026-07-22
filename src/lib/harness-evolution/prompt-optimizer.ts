import { db } from '@/lib/db'
import { createNamedLogger } from '@/lib/logger'

const logger = createNamedLogger('prompt-optimizer')

export async function analyzeLowScores(agentId: string, _threshold = 6) {
  const recent = await db.executionTrace.findMany({
    where: { agentId, feedback: 'negative' },
    orderBy: { createdAt: 'desc' },
    take: 10,
  })
  if (recent.length < 3) return null
  return {
    count: recent.length,
    corrections: recent.filter((t) => t.correctionText).map((t) => t.correctionText!),
    patterns: recent.map((t) => ({ input: t.userInput.slice(0, 200), reply: t.finalReply.slice(0, 200) })),
  }
}

export async function generatePromptOptimization(agentId: string) {
  const analysis = await analyzeLowScores(agentId)
  if (!analysis) return null
  const directions: string[] = []
  if (analysis.corrections.length > 0) {
    directions.push(`用户纠正建议：${analysis.corrections.slice(0, 3).join('；')}`)
  }
  directions.push(`近期 ${analysis.count} 条差评轨迹需要关注`)
  const content = `\n## 优化记录 [${new Date().toISOString()}]（自动触发）\n${directions.join('\n')}\n`
  logger.info('生成 Prompt 优化建议', { agentId, directions: directions.length })
  return { content, directions }
}
