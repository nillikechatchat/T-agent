// ====================================================
// 记忆上下文构建（从 hermes.ts 拆分）
// 负责：跨会话记忆上下文构建、任务提取
// ====================================================

import { db } from '@/lib/db'
import { chatCompletion } from '@/lib/llm'
import { localRuntime } from '@/lib/local-runtime'
import { createNamedLogger } from '@/lib/logger'

const logger = createNamedLogger('memory-context')

// 构建记忆上下文（跨会话）
export async function buildMemoryContext(agentId: string, currentConvId: string): Promise<string> {
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)
  const otherConvs = await db.conversation.findMany({
    where: {
      agentId,
      id: { not: currentConvId },
      updatedAt: { gte: weekAgo },
    },
    orderBy: { updatedAt: 'desc' },
    take: 3,
    select: { id: true, title: true },
  })
  const memories: string[] = []
  for (const oc of otherConvs) {
    const msgs = await db.message.findMany({
      where: { conversationId: oc.id, role: 'user' },
      orderBy: { createdAt: 'asc' },
      take: 3,
      select: { content: true },
    })
    if (msgs.length > 0) {
      memories.push(`【${oc.title}】${msgs.map((m) => m.content.slice(0, 100)).join(' | ')}`)
    }
  }
  if (memories.length === 0) return ''
  return `\n\n## 跨会话记忆（近 7 天用户偏好与历史）\n${memories.join('\n')}\n\n请在回复中适当引用这些记忆，保持对话连贯性。`
}

// 从助手回复中提取可执行任务
export async function extractTasksFromReply(agentId: string, conversationId: string, reply: string): Promise<void> {
  // 快速检测：回复中是否包含任务相关关键词
  const taskKeywords = ['待办', '任务', '下一步', 'action item', 'todo', '需要完成', '建议', '计划', '步骤']
  const hasTaskSignal = taskKeywords.some(kw => reply.toLowerCase().includes(kw.toLowerCase()))
  if (!hasTaskSignal) return

  try {
    const prompt = `分析以下 AI 助手的回复，提取其中隐含的可执行任务（action items）。

回复内容：
${reply.slice(0, 2000)}

提取规则：
- 只提取明确的、可执行的任务
- 每个任务包含 title（简短标题）和 description（描述）
- priority: low/medium/high/urgent
- 如果没有明确任务，返回空数组 []

返回 JSON 数组：
[{"title":"任务标题","description":"任务描述","priority":"medium"}]`

    const taskReply = await chatCompletion(
      [
        { role: 'system', content: '你是任务提取助手，只返回 JSON 数组。' },
        { role: 'user', content: prompt },
      ],
      { temperature: 0.3 }
    )
    const taskReplyContent = taskReply.content

    const jsonMatch = taskReplyContent.match(/\[[\s\S]*\]/)
    if (!jsonMatch) return

    const tasks = JSON.parse(jsonMatch[0]) as Array<{
      title: string; description: string; priority: string
    }>

    for (const task of tasks.slice(0, 5)) {
      // 避免重复创建（检查最近是否有相同标题的任务）
      const existing = await db.task.findFirst({
        where: { agentId, title: task.title, createdAt: { gte: new Date(Date.now() - 3600000) } },
        select: { id: true },
      })
      if (existing) continue

      await db.task.create({
        data: {
          agentId,
          title: task.title,
          description: `${task.description || ''}\n\n来源：对话自动提取`,
          priority: ['low', 'medium', 'high', 'urgent'].includes(task.priority) ? task.priority : 'medium',
          status: 'pending',
          progress: 0,
        },
      })
    }
  } catch (e) {
    logger.error('任务提取失败', { agentId, conversationId, error: (e as Error).message })
  }
}

// 异步记忆提取（不阻塞回复）
export function scheduleMemoryExtraction(
  agentId: string,
  conversationId: string,
  userContent: string,
  assistantReply: string
): void {
  if (!agentId || !conversationId) return
  localRuntime.memory
    .extractFromConversation(agentId, conversationId, [
      { role: 'user', content: userContent },
      { role: 'assistant', content: assistantReply },
    ])
    .catch((e) =>
      logger.error('记忆提取失败', { agentId, conversationId, error: (e as Error).message })
    )
}
