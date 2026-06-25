// ====================================================
// Pi-Agent 自我进化引擎
// 基于达尔文（自然选择）和女娲（造物重塑）技能
// 在每轮对话后自动评估表现，迭代优化人格/规则配置
// ====================================================

import { db } from '@/lib/db'
import { chatCompletion } from '@/lib/llm'
import { FALLBACK_MODEL } from '@/lib/constants'
import { createNamedLogger } from '@/lib/logger'
import { initAgentConfigFiles, updatePersonalityFile, updateRulesFile } from '@/lib/agent-config'

const logger = createNamedLogger('pi-evolution')

// 评分历史（内存缓存，用于检测连续低分）
const scoreHistory = new Map<string, number[]>()

/**
 * 评估智能体本轮对话表现
 * 返回 1-10 的评分及优化建议
 */
async function evaluateConversation(
  agentId: string,
  userMessage: string,
  assistantReply: string
): Promise<{ score: number; suggestion: string; shouldRefactor: boolean }> {
  try {
    const agent = await db.agent.findUnique({ where: { id: agentId } })
    if (!agent) return { score: 7, suggestion: '', shouldRefactor: false }

    const evalPrompt = [
      {
        role: 'system' as const,
        content: `你是 Pi 智能体的自我评估模块。请评估本轮对话的表现。

评分标准（1-10）：
- 10：完美，用户应该非常满意
- 8-9：优秀，准确且有帮助
- 6-7：合格，基本满足需求
- 4-5：不足，存在明显问题
- 1-3：很差，严重错误或偏离

输出严格的 JSON 格式：
{"score": 数字, "suggestion": "具体优化建议（一句话）", "shouldRefactor": true/false}

shouldRefactor 设为 true 的条件：
- 回复严重跑题
- 编造了事实
- 语气完全不对
- 连续多轮低分（由调用方判断，你只需基于本轮判断）`,
      },
      {
        role: 'user' as const,
        content: `智能体名称：${agent.name}\n用户消息：${userMessage.slice(0, 500)}\n助手回复：${assistantReply.slice(0, 1000)}`,
      },
    ]

    const result = await chatCompletion(evalPrompt, {
      model: agent.model || FALLBACK_MODEL,
      temperature: 0.3,
    })

    const text = result.content.trim()
    const jsonText = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim()
    const parsed = JSON.parse(jsonText)

    const score = Math.max(1, Math.min(10, Number(parsed.score) || 7))
    const suggestion = String(parsed.suggestion || '')
    const shouldRefactor = Boolean(parsed.shouldRefactor)

    return { score, suggestion, shouldRefactor }
  } catch (e) {
    logger.error('评估对话表现失败', { agentId, error: (e as Error).message })
    return { score: 7, suggestion: '', shouldRefactor: false }
  }
}

/**
 * 记录评分到历史
 */
function recordScore(agentId: string, score: number): void {
  const history = scoreHistory.get(agentId) || []
  history.push(score)
  // 只保留最近 10 轮
  if (history.length > 10) history.shift()
  scoreHistory.set(agentId, history)
}

/**
 * 检查是否需要触发女娲技能（连续 3 轮 < 6 分）
 */
function shouldTriggerNuwa(agentId: string): boolean {
  const history = scoreHistory.get(agentId) || []
  if (history.length < 3) return false
  const last3 = history.slice(-3)
  return last3.every((s) => s < 6)
}

/**
 * 通过达尔文技能微调人格配置
 */
async function darwinOptimize(
  agentId: string,
  score: number,
  suggestion: string
): Promise<void> {
  try {
    const optimization = `本轮评分 ${score}/10。优化建议：${suggestion}`

    await updatePersonalityFile(agentId, optimization, score)

    // 更新数据库中的智能体配置（微调温度等参数）
    const agent = await db.agent.findUnique({ where: { id: agentId } })
    if (agent) {
      // 低分时略微降低温度（更保守），高分时略微提升（更发散）
      const tempDelta = score < 5 ? -0.05 : score > 8 ? 0.05 : 0
      const newTemp = Math.max(0.1, Math.min(1.0, agent.temperature + tempDelta))

      if (Math.abs(newTemp - agent.temperature) > 0.001) {
        await db.agent.update({
          where: { id: agentId },
          data: { temperature: newTemp },
        })
        logger.info('达尔文优化：已调整温度', {
          agentId,
          oldTemp: agent.temperature,
          newTemp,
          score,
        })
      }
    }
  } catch (e) {
    logger.error('达尔文优化失败', { agentId, error: (e as Error).message })
  }
}

/**
 * 通过女娲技能重构规则配置
 */
async function nuwaRefactor(
  agentId: string,
  suggestion: string
): Promise<void> {
  try {
    const refactorContent = `触发女娲技能：系统性规则重构
原因：连续 3 轮评分 < 6
建议：${suggestion}
重构内容：
1. 重新评估交互准则
2. 调整语气和回复结构
3. 强化事实核查机制`

    await updateRulesFile(agentId, refactorContent)

    // 创建 AgentVersion 快照（支持回滚）
    const agent = await db.agent.findUnique({ where: { id: agentId } })
    if (agent) {
      const lastVersion = await db.agentVersion.findFirst({
        where: { agentId },
        orderBy: { version: 'desc' },
      })
      const nextVersion = (lastVersion?.version || 0) + 1

      await db.agentVersion.create({
        data: {
          agentId,
          version: nextVersion,
          name: agent.name,
          description: agent.description,
          systemPrompt: agent.systemPrompt,
          model: agent.model,
          temperature: agent.temperature,
          capabilities: agent.capabilities,
          tags: agent.tags,
          config: '{}',
          note: `女娲重构：连续低分，规则系统性重构`,
        },
      })

      logger.info('女娲重构完成，已创建版本快照', {
        agentId,
        version: nextVersion,
      })
    }
  } catch (e) {
    logger.error('女娲重构失败', { agentId, error: (e as Error).message })
  }
}

/**
 * Pi-Agent 自我进化主入口
 * 在每轮对话后异步调用
 */
export async function piEvolve(
  agentId: string,
  userMessage: string,
  assistantReply: string
): Promise<void> {
  try {
    // 1. 确保配置文件已初始化
    await initAgentConfigFiles(agentId)

    // 2. 评估本轮表现
    const { score, suggestion, shouldRefactor } = await evaluateConversation(
      agentId,
      userMessage,
      assistantReply
    )

    // 3. 记录评分
    recordScore(agentId, score)
    logger.info('对话评估完成', { agentId, score, suggestion })

    // 4. 达尔文优化：评分 < 7 时微调人格
    if (score < 7 && suggestion) {
      await darwinOptimize(agentId, score, suggestion)
    }

    // 5. 女娲重构：连续 3 轮 < 6 分 或 shouldRefactor 为 true 时触发
    if (shouldTriggerNuwa(agentId) || shouldRefactor) {
      logger.warn('触发女娲技能', { agentId, reason: shouldRefactor ? '单轮严重问题' : '连续低分' })
      await nuwaRefactor(agentId, suggestion)
      // 重置评分历史
      scoreHistory.set(agentId, [])
    }

    // 6. 同步记忆到工作空间
    const { syncMemoriesToWorkspace } = await import('@/lib/agent-config')
    await syncMemoriesToWorkspace(agentId)
  } catch (e) {
    logger.error('Pi 进化失败', { agentId, error: (e as Error).message })
  }
}

/**
 * 判断是否为 pi-agent
 */
export async function isPiAgent(agentId: string): Promise<boolean> {
  try {
    const agent = await db.agent.findUnique({
      where: { id: agentId },
      select: { type: true },
    })
    return agent?.type === 'pi'
  } catch {
    return false
  }
}
