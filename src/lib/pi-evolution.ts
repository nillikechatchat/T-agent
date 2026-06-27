// ====================================================
// Pi-Agent 自我进化引擎
// 基于达尔文（自然选择）和女娲（造物重塑）技能
// 在每轮对话后自动评估表现，迭代优化人格/规则配置
// ====================================================

import { db } from '@/lib/db'
import { chatCompletion, resolveModel } from '@/lib/llm'
import { FALLBACK_MODEL } from '@/lib/constants'
import { createNamedLogger } from '@/lib/logger'
import { initAgentConfigFiles, updatePersonalityFile, refactorPersonalityFile, refactorRulesFile } from '@/lib/agent-config'

const logger = createNamedLogger('pi-evolution')

// 进化硬度等级（借鉴 scale-engine Cortex harness 理念）
// 0.3 = 轻微微调（追加注意事项），0.6 = 中等调整（更新人格段落），0.9 = 全量重构
type EvolutionHardness = 0.3 | 0.6 | 0.9

// 评分历史（内存缓存，用于检测连续低分）
const scoreHistory = new Map<string, number[]>()

// 评分历史持久化文件名（存放在工作空间，进程重启后可恢复）
const SCORE_HISTORY_FILE = 'score-history.json'

/**
 * 从工作空间文件加载评分历史到内存缓存（进程重启后恢复）
 * 若内存已有缓存则跳过
 */
async function loadScoreHistory(agentId: string): Promise<void> {
  if (scoreHistory.has(agentId)) return // 内存已有
  try {
    const { readFile } = await import('@/lib/workspace')
    const fileContent = await readFile(agentId, SCORE_HISTORY_FILE)
    const history = JSON.parse(fileContent)
    if (Array.isArray(history)) {
      scoreHistory.set(
        agentId,
        history.filter((s): s is number => typeof s === 'number')
      )
    }
  } catch {
    // 文件不存在或解析失败，忽略
  }
}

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
 * 检查是否需要触发女娲技能（连续 3 轮 < 6 分）
 * 内存 miss 时从工作空间文件恢复
 */
async function shouldTriggerNuwa(agentId: string): Promise<boolean> {
  let history = scoreHistory.get(agentId)
  if (!history || history.length === 0) {
    // 内存 miss，从文件恢复
    try {
      const { readFile } = await import('@/lib/workspace')
      const fileContent = await readFile(agentId, SCORE_HISTORY_FILE)
      history = JSON.parse(fileContent)
      if (Array.isArray(history)) {
        scoreHistory.set(
          agentId,
          history.filter((s): s is number => typeof s === 'number')
        )
      }
    } catch {
      history = []
    }
  }
  if (!history || history.length < 3) return false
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
    // 改进覆盖模式：用 refactorRulesFile 让 LLM 改写后覆盖（而非 updateRulesFile 追加）
    const directions = [
      '触发女娲技能：系统性规则重构（原因：连续 3 轮评分 < 6）',
      `优化建议：${suggestion}`,
      '重新评估交互准则',
      '调整语气和回复结构',
      '强化事实核查机制',
    ]

    await refactorRulesFile(agentId, directions)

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
 * 提取温度调整为独立函数
 * 低分略微降温（更保守），高分略微升温（更发散）
 */
async function adjustTemperature(agentId: string, score: number): Promise<void> {
  const agent = await db.agent.findUnique({ where: { id: agentId } })
  if (!agent) return
  const tempDelta = score < 5 ? -0.05 : score > 8 ? 0.05 : 0
  const newTemp = Math.max(0.1, Math.min(1.0, agent.temperature + tempDelta))
  if (Math.abs(newTemp - agent.temperature) > 0.001) {
    await db.agent.update({ where: { id: agentId }, data: { temperature: newTemp } })
    logger.info('温度已调整', { agentId, oldTemp: agent.temperature, newTemp, score })
  }
}

/**
 * 按硬度执行进化
 * - 0.3 轻微：追加注意事项到 personality.md（追加模式，轻度调整）
 * - 0.6 中等：LLM 改进人格配置（覆盖模式）+ 微调温度
 * - 0.9 高硬度：全量重构人格+规则（覆盖模式，女娲）+ 版本快照 + 温度调整
 */
async function evolveAtHardness(
  agentId: string,
  score: number,
  suggestion: string,
  hardness: EvolutionHardness
): Promise<void> {
  // 高分不进化
  if (score >= 7) return

  if (hardness === 0.3) {
    // 低硬度：追加注意事项到 personality.md（追加模式）
    await updatePersonalityFile(agentId, `⚠️ 注意：${suggestion}（硬度 0.3）`, score)
  } else if (hardness === 0.6) {
    // 中硬度：LLM 改进人格配置（覆盖模式）+ 微调温度
    await refactorPersonalityFile(agentId, [`硬度 0.6 中等调整：${suggestion}`])
    await adjustTemperature(agentId, score)
  } else {
    // 高硬度：全量重构人格 + 规则（覆盖模式）+ 版本快照 + 温度调整
    await refactorPersonalityFile(agentId, [`硬度 0.9 全量重构：${suggestion}`])
    await nuwaRefactor(agentId, suggestion) // 内含 refactorRulesFile（覆盖）+ 版本快照
    await adjustTemperature(agentId, score)
    scoreHistory.set(agentId, []) // 重置历史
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
    // 0. 从工作空间恢复评分历史（进程重启后不丢失连续低分判断）
    await loadScoreHistory(agentId)

    // 1. 确保配置文件已初始化
    await initAgentConfigFiles(agentId)

    // 2. 评估本轮表现
    const { score, suggestion } = await evaluateConversation(
      agentId,
      userMessage,
      assistantReply
    )

    // 3. 记录评分（内存 + 工作空间文件双写）
    await recordScore(agentId, score)
    logger.info('对话评估完成', { agentId, score, suggestion })

    // 4. 根据评分动态选择进化硬度（借鉴 scale-engine Cortex harness 理念）
    const hardness = selectHardness(score, scoreHistory.get(agentId) || [])
    logger.info('进化硬度已选择', { agentId, score, hardness })

    // 5. 按硬度执行进化
    await evolveAtHardness(agentId, score, suggestion, hardness)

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
