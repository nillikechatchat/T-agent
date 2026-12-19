// ====================================================
// Pi-Agent 自我进化引擎
// 基于达尔文（自然选择）和女娲（造物重塑）技能
// 在每轮对话后自动评估表现，迭代优化人格/规则配置
// ====================================================

import { db } from '@/lib/db'
import { chatCompletion, resolveModel } from '@/lib/llm'
import { createNamedLogger } from '@/lib/logger'
import { createEvaluationCandidate } from '@/lib/evolution/evaluation-dataset'

const logger = createNamedLogger('pi-evolution')

// 进化硬度等级（借鉴 scale-engine Cortex harness 理念）
// 0.3 = 轻微微调（追加注意事项），0.6 = 中等调整（更新人格段落），0.9 = 全量重构
type EvolutionHardness = 0.3 | 0.6 | 0.9

// 评分历史（内存缓存，用于检测连续低分）
const scoreHistory = new Map<string, number[]>()

// 评分历史持久化文件名（存放在工作空间，进程重启后可恢复）
const SCORE_HISTORY_FILE = 'score-history.json'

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

    // 读取最近的做梦洞察作为进化上下文
    let dreamContext = ''
    try {
      const recentDreams = await db.dream.findMany({
        where: { agentId },
        orderBy: { createdAt: 'desc' },
        take: 1,
      })
      if (recentDreams.length > 0 && recentDreams[0].outputInsights) {
        try {
          const insights = JSON.parse(recentDreams[0].outputInsights)
          if (Array.isArray(insights) && insights.length > 0) {
            dreamContext = `\n\n## 近期做梦洞察\n${insights.map((i: string) => `- ${i}`).join('\n')}`
          }
        } catch {}
      }
    } catch {}

    // 读取最近的长期记忆作为进化上下文
    let memoryContext = ''
    try {
      const memories = await db.memory.findMany({
        where: { agentId },
        orderBy: { importance: 'desc' },
        take: 5,
      })
      if (memories.length > 0) {
        memoryContext = `\n\n## 历史记忆（按重要性排序）\n${memories.map(m => `- [${m.type}] ${m.summary || m.content.slice(0, 80)}`).join('\n')}`
      }
    } catch {}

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
        content: `智能体名称：${agent.name}\n用户消息：${userMessage.slice(0, 500)}\n助手回复：${assistantReply.slice(0, 1000)}${dreamContext}${memoryContext}`,
      },
    ]

    const result = await chatCompletion(evalPrompt, {
      model: await resolveModel(agent.model),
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
 * 记录评分到历史（内存 + 工作空间文件双写）
 */
async function recordScore(agentId: string, score: number): Promise<void> {
  // 内存缓存
  const history = scoreHistory.get(agentId) || []
  history.push(score)
  // 只保留最近 10 轮
  if (history.length > 10) history.shift()
  scoreHistory.set(agentId, history)

  // 持久化到工作空间文件（进程重启后可恢复）
  try {
    const { ensureWorkspace, writeFile } = await import('@/lib/workspace')
    await ensureWorkspace(agentId)
    await writeFile(agentId, SCORE_HISTORY_FILE, JSON.stringify(history))
  } catch {
    // 持久化失败不阻塞进化
  }
}

/**
 * 根据评分动态选择进化硬度（借鉴 scale-engine Cortex harness 理念）
 * - score <= 3：单轮严重问题 → 0.9 全量重构
 * - 连续 3 轮 < 6 分：→ 0.9 全量重构（原女娲触发条件）
 * - 4-5 分：→ 0.6 中等调整
 * - 6 分：→ 0.3 轻微微调
 * - >= 7：不触发实际进化（由调用方判断）
 */
function selectHardness(score: number, history: number[]): EvolutionHardness {
  // 单轮严重问题 → 高硬度
  if (score <= 3) return 0.9
  // 连续 3 轮 < 6 分 → 高硬度（原女娲触发条件）
  if (history.length >= 3) {
    const last3 = history.slice(-3)
    if (last3.every((s) => s < 6)) return 0.9
  }
  // 单轮 4-5 分 → 中等硬度
  if (score < 6) return 0.6
  // 单轮 6 分 → 轻微微调
  if (score < 7) return 0.3
  // 7 分以上不触发进化
  return 0.3 // 默认最低硬度（不触发实际进化，由调用方判断）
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
    // 仅采集评分与改进信号，不再直接修改线上配置。
    const { score, suggestion } = await evaluateConversation(
      agentId,
      userMessage,
      assistantReply
    )

    await recordScore(agentId, score)
    logger.info('对话评估完成', { agentId, score, suggestion })
    const hardness = selectHardness(score, scoreHistory.get(agentId) || [])
    if (score < 7 || suggestion) {
      await createEvaluationCandidate({
        agentId,
        source: 'auto_score',
        inputSummary: userMessage,
        category: 'general',
        outcome: {
          score,
          suggestion,
          hardness,
          assistantReply: assistantReply.slice(0, 4000),
          policy: 'requires_confirmed_regression_case_and_human_approval',
        },
      })
    }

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
