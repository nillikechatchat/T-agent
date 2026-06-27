// ====================================================
// 本地运行时：记忆 + 做梦模块
// 提供 agent 的记忆管理（存储/检索/上下文构建/对话提取）
// 与做梦功能（离线记忆整理/洞察生成/记忆强化）
// 所有数据持久化到 DB（Memory / Dream 表）
// ====================================================

import { db } from '@/lib/db'
import { chatCompletion, resolveModel } from '@/lib/llm'
import { FALLBACK_MODEL } from '@/lib/constants'

// ----------------------------------------------------
// 类型定义
// ----------------------------------------------------

export type MemoryType =
  | 'short_term'
  | 'long_term'
  | 'episodic'
  | 'semantic'
  | 'preference'

export type DreamType =
  | 'consolidation'
  | 'insight'
  | 'rehearsal'
  | 'nightmare'

export interface MemoryItem {
  id: string
  agentId: string
  type: string
  category: string
  content: string
  summary: string
  importance: number
  accessCount: number
  decay: number
  source: string
  sourceId: string
  tags: string
  metadata: string
  createdAt: Date
  lastAccessed: Date
  consolidated: boolean
}

export interface MemoryListResult {
  memories: MemoryItem[]
  total: number
}

export interface MemoryCreateInput {
  agentId: string
  type?: MemoryType
  category?: string
  content: string
  summary?: string
  importance?: number
  source?: string
  sourceId?: string
  tags?: string
  metadata?: string
}

export interface DreamItem {
  id: string
  agentId: string
  type: string
  status: string
  inputMemories: string
  outputInsights: string
  summary: string
  newMemories: number
  consolidated: number
  forgotten: number
  duration: number
  model: string
  createdAt: Date
  completedAt: Date | null
}

export interface DreamResult {
  dream: DreamItem
  insights: string[]
}

export interface RuntimeStats {
  // 兼容字段（旧）
  memoryCount: number
  dreamCount: number
  lastDreamAt: Date | null
  topMemories: MemoryItem[]
  // 前端期望字段（新）
  totalMemories: number
  shortTermMemories: number
  longTermMemories: number
  preferences: number
  avgImportance: number
  totalDreams: number
}

// ----------------------------------------------------
// 记忆模块
// ----------------------------------------------------

class MemoryModule {
  /**
   * 构建记忆上下文：根据用户最新消息检索相关记忆，组装成系统提示片段
   * 返回空字符串表示无相关记忆
   */
  async buildContext(agentId: string, query: string): Promise<string> {
    if (!query || query.length < 2) return ''
    try {
      // 1. 关键词命中的记忆（retrieve 内部已更新访问次数）
      const matched = await this.retrieve(agentId, query, { limit: 5 })

      // 2. 始终注入的高重要性记忆（无论关键词是否命中），提升检索命中率
      const topMemories = (await db.memory.findMany({
        where: { agentId },
        orderBy: { importance: 'desc' },
        take: 3,
      })) as MemoryItem[]

      // 3. 合并去重：命中的在前，兜底高重要性记忆在后
      const matchedIds = new Set(matched.map((m) => m.id))
      const all = [...matched, ...topMemories.filter((t) => !matchedIds.has(t.id))]
      if (all.length === 0) return ''

      const lines = all.map((m, i) =>
        `${i + 1}. [${m.category}] ${m.summary || m.content.slice(0, 120)}`
      )
      return `\n\n## 历史记忆（与当前话题相关）\n${lines.join('\n')}\n`
    } catch (e) {
      console.error('[localRuntime.memory.buildContext] error:', (e as Error).message)
      return ''
    }
  }

  /**
   * 检索记忆：基于关键词 LIKE 查询 + 重要性排序
   * 同时更新 accessCount 和 lastAccessed（访问即强化）
   */
  async retrieve(
    agentId: string,
    query: string,
    opts?: { limit?: number }
  ): Promise<MemoryItem[]> {
    const limit = Math.min(opts?.limit ?? 10, 50)
    // 关键词切分：支持空格与中英文标点（提升中文查询命中率）
    const keywords = query.trim().split(/[\s，。、,.;；！？!?]+/).filter((k) => k.length >= 2)
    if (keywords.length === 0) return []

    // 构造 OR 条件：整句匹配 + 各关键词匹配 content/tags/summary
    const orClauses = [
      { content: { contains: query.slice(0, 200) } },
      ...keywords.flatMap((kw) => [
        { content: { contains: kw } },
        { tags: { contains: kw } },
        { summary: { contains: kw } },
      ]),
    ]

    const items = await db.memory.findMany({
      where: {
        agentId,
        AND: [{ OR: orClauses }],
      },
      orderBy: [{ importance: 'desc' }, { lastAccessed: 'desc' }],
      take: limit,
    })

    // 异步更新访问次数（不阻塞返回）
    if (items.length > 0) {
      const now = new Date()
      Promise.all(
        items.map((m) =>
          db.memory.update({
            where: { id: m.id },
            data: { accessCount: { increment: 1 }, lastAccessed: now },
          }).catch(() => {})
        )
      ).catch(() => {})
    }

    return items as MemoryItem[]
  }

  /**
   * 列出记忆（分页 + 可按类型过滤）
   */
  async list(
    agentId: string,
    opts?: { limit?: number; offset?: number; type?: MemoryType }
  ): Promise<MemoryListResult> {
    const limit = Math.min(opts?.limit ?? 50, 200)
    const offset = opts?.offset ?? 0
    const where: { agentId: string; type?: string } = { agentId }
    if (opts?.type) where.type = opts.type

    const [memories, total] = await Promise.all([
      db.memory.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }],
        take: limit,
        skip: offset,
      }),
      db.memory.count({ where }),
    ])

    return { memories: memories as MemoryItem[], total }
  }

  /**
   * 创建记忆
   */
  async create(input: MemoryCreateInput): Promise<MemoryItem> {
    const memory = await db.memory.create({
      data: {
        agentId: input.agentId,
        type: input.type || 'short_term',
        category: input.category || 'general',
        content: input.content,
        summary: input.summary || '',
        importance: input.importance ?? 0.5,
        source: input.source || 'manual',
        sourceId: input.sourceId || '',
        tags: input.tags || '',
        metadata: input.metadata || '{}',
      },
    })
    return memory as MemoryItem
  }

  /**
   * 删除单条记忆
   */
  async delete(memoryId: string): Promise<void> {
    await db.memory.delete({ where: { id: memoryId } })
  }

  /**
   * 清空指定 agent 的所有记忆
   */
  async clearAll(agentId: string): Promise<number> {
    const result = await db.memory.deleteMany({ where: { agentId } })
    return result.count
  }

  /**
   * 从对话中提取记忆：调用 LLM 分析对话内容，自动抽取关键事实/偏好/事件
   * 失败时静默（不抛错），由调用方决定是否处理
   */
  async extractFromConversation(
    agentId: string,
    conversationId: string,
    messages: Array<{ role: 'user' | 'assistant' | 'system'; content: string }>
  ): Promise<MemoryItem[]> {
    try {
      const transcript = messages
        .filter((m) => m.role !== 'system')
        .map((m) => `${m.role === 'user' ? '用户' : '助手'}: ${m.content}`)
        .join('\n\n')
        .slice(0, 4000)

      // 轻量门：对话过短不抽取（避免"你好""谢谢"触发无意义抽取）
      if (!transcript || transcript.length < 30) return []

      const extractPrompt = [
        {
          role: 'system' as const,
          content: `你是一个记忆提取器。从以下对话中提取值得长期记住的关键信息。只提取有实质价值的内容。

## 抽取规则
- type: preference（偏好）| fact（事实）| event（事件）| insight（洞察）
  - preference: 用户偏好/习惯
  - fact: 客观事实
  - event: 发生的事件
  - insight: 洞察/结论
- importance: 0.9=核心偏好/重要事实；0.7=有价值信息；0.5=一般信息；0.3=边缘信息
  - 低于 0.3 的不要输出
- tags: 用中文关键词（如"编程偏好""项目背景""技术决策"），2-3 个标签，不要用英文枚举
- content: 用中文简洁描述（一句话）

## 不要抽取的内容
- 寒暄、问候（如"你好""谢谢""再见"）
- 无实质信息的对话
- 临时性、一次性信息（如"今天天气不错"）

## 输出格式
严格的 JSON 数组，每项：
{"type":"preference|fact|event|insight","content":"具体内容","importance":0.0-1.0,"tags":["中文标签1","中文标签2"]}
只输出 JSON 数组，不要其他文字。若无值得记忆的内容，输出 []。`,
        },
        { role: 'user' as const, content: transcript },
      ]

      // 使用默认模型（平台配置或 fallback），而非固定的 FALLBACK_MODEL
      const model = await resolveModel()
      const result = await chatCompletion(extractPrompt, {
        model,
        temperature: 0.3,
      })

      const text = result.content.trim()
      // 尝试解析 JSON（兼容 ```json 包裹）
      const jsonText = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim()
      const parsed = JSON.parse(jsonText)
      if (!Array.isArray(parsed)) return []

      const created: MemoryItem[] = []
      for (const item of parsed.slice(0, 10)) {
        if (!item || typeof item.content !== 'string' || !item.content) continue
        // importance 阈值：低于 0.3 不写入（低质量记忆直接丢弃）
        const importance = typeof item.importance === 'number' ? item.importance : 0.5
        if (importance < 0.3) continue
        try {
          const memory = await this.create({
            agentId,
            type: 'long_term',
            category: item.type || 'general',
            content: item.content,
            summary: item.content.slice(0, 80),
            importance,
            source: 'conversation',
            sourceId: conversationId,
            // tags 中文化：优先使用 LLM 输出的中文 tags，回退到 type
            tags: Array.isArray(item.tags) ? item.tags.join(',') : item.type || '',
          })
          created.push(memory)
        } catch {
          // 单条创建失败跳过
        }
      }

      // 记忆写入后，异步同步到工作空间（防抖，不阻塞对话）
      try {
        const { syncMemoriesToWorkspace } = await import('@/lib/agent-config')
        // 防抖：5 秒内多次调用只执行一次
        if (!(globalThis as any)._memorySyncTimer) {
          ;(globalThis as any)._memorySyncTimer = setTimeout(async () => {
            ;(globalThis as any)._memorySyncTimer = null
            try {
              await syncMemoriesToWorkspace(agentId)
            } catch {}
          }, 5000)
        }
      } catch {}

      return created
    } catch (e) {
      console.error('[localRuntime.memory.extractFromConversation] error:', (e as Error).message)
      return []
    }
  }
}

// ----------------------------------------------------
// 做梦模块
// ----------------------------------------------------

class DreamModule {
  /**
   * 列出指定 agent 的做梦记录
   */
  async list(agentId: string, opts?: { limit?: number }): Promise<DreamItem[]> {
    const limit = Math.min(opts?.limit ?? 20, 100)
    const dreams = await db.dream.findMany({
      where: { agentId },
      orderBy: [{ createdAt: 'desc' }],
      take: limit,
    })
    return dreams as DreamItem[]
  }

  /**
   * 触发做梦：根据类型执行不同的记忆整理流程
   * - consolidation: 合并相似记忆，强化重要记忆
   * - insight: 从历史记忆中生成新洞察
   * - rehearsal: 复习重要记忆，提升 accessCount
   * - nightmare: 识别并遗忘低价值记忆
   */
  async dream(
    agentId: string,
    opts: { type?: DreamType; model?: string }
  ): Promise<DreamResult> {
    const type = opts.type || 'consolidation'
    // model 由调用方传入（已通过 getDefaultModel 获取全局默认模型）
    const model = opts.model || FALLBACK_MODEL
    const start = Date.now()

    // 创建 dream 记录
    const dream = await db.dream.create({
      data: {
        agentId,
        type,
        status: 'processing',
        model,
      },
    })

    try {
      // 取出该 agent 最近的记忆作为输入
      const memories = await db.memory.findMany({
        where: { agentId },
        orderBy: [{ importance: 'desc' }, { lastAccessed: 'desc' }],
        take: 30,
      })

      const memoryText = memories
        .map((m, i) => `${i + 1}. [${m.category}] ${m.summary || m.content.slice(0, 100)}`)
        .join('\n')

      const promptMap: Record<DreamType, string> = {
        consolidation: '请整理以下记忆，合并重复项，强化重要记忆。输出整理后的记忆列表（JSON 数组，每项含 original_index 和 action: keep/merge/strengthen）。',
        insight: '请从以下记忆中提炼出 3-5 条新的洞察。输出 JSON 数组，每项含 content 和 related_indices。',
        rehearsal: '请复习以下记忆，选出最重要的 5 条进行强化。输出 JSON 数组，含 original_index。',
        nightmare: '请识别以下记忆中价值较低或已过时的项。输出 JSON 数组，含 original_index 和 action: forget。',
      }

      const result = await chatCompletion(
        [
          {
            role: 'system',
            content: `你是记忆整理器（做梦模块）。${promptMap[type]}\n只输出 JSON 数组，不要其他文字。`,
          },
          { role: 'user', content: `## 记忆列表\n${memoryText || '（暂无记忆）'}` },
        ],
        { model, temperature: 0.4 }
      )

      const text = result.content.trim()
      const jsonText = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim()

      let insights: string[] = []
      let consolidated = 0
      let forgotten = 0
      let newMemories = 0

      try {
        const parsed = JSON.parse(jsonText)
        if (Array.isArray(parsed)) {
          insights = parsed
            .map((x: { content?: string; insight?: string }) => (typeof x?.content === 'string' ? x.content : (typeof x?.insight === 'string' ? x.insight : null)))
            .filter(Boolean)
            .slice(0, 10) as string[]

          // 对 insight 类型，将生成的洞察存为新记忆
          if (type === 'insight') {
            for (const insight of insights.slice(0, 5)) {
              try {
                await db.memory.create({
                  data: {
                    agentId,
                    type: 'long_term',
                    category: 'insight',
                    content: insight,
                    summary: insight.slice(0, 80),
                    importance: 0.8,
                    source: 'dream',
                    sourceId: dream.id,
                  },
                })
                newMemories++
              } catch {}
            }
          }

          // 根据不同类型执行实际的记忆操作
          for (const item of parsed) {
            const idx = typeof item.original_index === 'number' ? item.original_index - 1 : -1
            const mem = idx >= 0 && idx < memories.length ? memories[idx] : null
            if (!mem) continue

            const action = item.action || ''
            try {
              if (type === 'nightmare' || action === 'forget') {
                // 噩梦类型：删除价值低的记忆
                await db.memory.delete({ where: { id: mem.id } })
                forgotten++
              } else if (action === 'strengthen' || type === 'rehearsal') {
                // 强化类型：增加重要性和访问次数
                await db.memory.update({
                  where: { id: mem.id },
                  data: {
                    importance: Math.min(1, (mem.importance ?? 0.5) + 0.1),
                    accessCount: { increment: 1 },
                    lastAccessed: new Date(),
                  },
                })
                consolidated++
              } else if (action === 'merge' && item.merged_content) {
                // 合并类型：更新内容
                await db.memory.update({
                  where: { id: mem.id },
                  data: {
                    content: String(item.merged_content),
                    summary: String(item.merged_content).slice(0, 80),
                  },
                })
                consolidated++
              } else if (action === 'keep' || type === 'consolidation') {
                // 整理类型：真正提升重要性（之前只计数不改记忆，导致做梦无实际效果）
                await db.memory.update({
                  where: { id: mem.id },
                  data: {
                    importance: Math.min(1, (mem.importance ?? 0.5) + 0.1),
                  },
                })
                consolidated++
              }
            } catch {}
          }
        }
      } catch {
        // JSON 解析失败，忽略
      }

      // 生成有意义的摘要
      let summary: string
      if (insights.length > 0) {
        summary = insights.slice(0, 3).join('；')
      } else {
        const parts: string[] = []
        if (consolidated > 0) parts.push(`强化 ${consolidated} 条`)
        if (forgotten > 0) parts.push(`遗忘 ${forgotten} 条`)
        if (newMemories > 0) parts.push(`生成 ${newMemories} 条洞察`)
        summary = parts.length > 0 ? parts.join('，') : '做梦完成（无记忆变更）'
      }

      // 更新 dream 记录为完成
      const updated = await db.dream.update({
        where: { id: dream.id },
        data: {
          status: 'completed',
          completedAt: new Date(),
          duration: Date.now() - start,
          inputMemories: JSON.stringify(memories.map((m) => m.id)),
          outputInsights: JSON.stringify(insights),
          summary,
          newMemories,
          consolidated,
          forgotten,
        },
      })

      return {
        dream: updated as DreamItem,
        insights,
      }
    } catch (e) {
      // 失败：更新 dream 记录为 failed
      await db.dream.update({
        where: { id: dream.id },
        data: {
          status: 'failed',
          completedAt: new Date(),
          duration: Date.now() - start,
          summary: `做梦失败：${(e as Error).message}`,
        },
      })
      throw e
    }
  }
}

// ----------------------------------------------------
// 统计模块
// ----------------------------------------------------

async function getStats(agentId: string): Promise<RuntimeStats> {
  const [memoryCount, dreamCount, topMemories, lastDream, shortTermCount, longTermCount, preferenceCount, avgAgg] = await Promise.all([
    db.memory.count({ where: { agentId } }),
    db.dream.count({ where: { agentId } }),
    db.memory.findMany({
      where: { agentId },
      orderBy: [{ importance: 'desc' }, { lastAccessed: 'desc' }],
      take: 5,
    }),
    db.dream.findFirst({
      where: { agentId },
      orderBy: [{ createdAt: 'desc' }],
    }),
    db.memory.count({ where: { agentId, type: 'short_term' } }),
    db.memory.count({ where: { agentId, type: 'long_term' } }),
    db.memory.count({ where: { agentId, type: 'preference' } }),
    db.memory.aggregate({ where: { agentId }, _avg: { importance: true } }),
  ])

  return {
    // 兼容旧字段
    memoryCount,
    dreamCount,
    lastDreamAt: lastDream?.createdAt || null,
    topMemories: topMemories as MemoryItem[],
    // 前端期望字段
    totalMemories: memoryCount,
    shortTermMemories: shortTermCount,
    longTermMemories: longTermCount,
    preferences: preferenceCount,
    avgImportance: avgAgg._avg.importance ?? 0,
    totalDreams: dreamCount,
  }
}

// ----------------------------------------------------
// 导出单例
// ----------------------------------------------------

export const localRuntime = {
  memory: new MemoryModule(),
  dream: new DreamModule(),
  getStats,
}
