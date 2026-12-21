// ====================================================
// 本地运行时：记忆 + 做梦模块
// 提供 agent 的记忆管理（存储/检索/上下文构建/对话提取）
// 与做梦功能（离线记忆整理/洞察生成/记忆强化）
// 所有数据持久化到 DB（Memory / Dream 表）
// ====================================================

import { db } from '@/lib/db'
import { chatCompletion, resolveModel } from '@/lib/llm'
import { FALLBACK_MODEL } from '@/lib/constants'
import { hybridRank } from '@/lib/rag/hybrid-search'
import {
  getFeedbackAdjustedImportance,
  normalizeMemoryEvidence,
  type MemoryEvidence,
} from '@/lib/memory-learning'

// ----------------------------------------------------
// 记忆治理常量
// ----------------------------------------------------

/**
 * 记忆总量上限：超过此数量触发自动遗忘
 * 动态上限由 memory-growth.ts 的 getPolicy().currentMemoryLimit 提供；
 * 此处为静态回退（当 memory-growth 模块不可用时使用）
 * 与 memory-growth.ts 的 DEFAULT_BASELINE_MEMORY_LIMIT 保持一致
 */
const MEMORY_LIMIT = 300

/**
 * 遗忘批量数：超过上限时，批量清理超出部分
 * 取上限的 10% + 额外缓冲，避免频繁触发遗忘
 */
const FORGET_BATCH = Math.ceil(MEMORY_LIMIT * 0.1) + 10

/**
 * 去重相似度阈值：Jaccard 相似度 >= 此值视为重复
 */
const DEDUP_SIMILARITY_THRESHOLD = 0.7

/**
 * 时间衰减阈值：N 天未访问且 importance < 0.5 的记忆候选遗忘
 */
const STALE_DAYS = 30

/**
 * 防污染：内容最小长度
 */
const MIN_CONTENT_LENGTH = 5

/**
 * 防污染：内容最大长度（超出截断）
 */
const MAX_CONTENT_LENGTH = 2000

/**
 * 防污染黑名单关键词（出现则拒绝写入）
 * 仅匹配明确的注入/攻击模式，避免误伤正常内容
 */
const POLLUTION_MARKERS = [
  '<script', 'javascript:', 'onerror=', 'onload=',
  'drop table', 'sql injection',
  'exec(', 'eval(',
]

// ----------------------------------------------------
// 记忆治理辅助函数
// ----------------------------------------------------

/**
 * 计算两个字符串的 Jaccard 相似度（基于字符 bigram）
 * 用于去重：相似度 >= 0.7 视为重复
 */
function jaccardSimilarity(a: string, b: string): number {
  if (!a || !b) return 0
  if (a === b) return 1
  const bigrams = (s: string) => {
    const set = new Set<string>()
    const str = s.toLowerCase().replace(/\s+/g, '')
    for (let i = 0; i < str.length - 1; i++) {
      set.add(str.slice(i, i + 2))
    }
    return set
  }
  const setA = bigrams(a)
  const setB = bigrams(b)
  if (setA.size === 0 && setB.size === 0) return 1
  let intersection = 0
  for (const bg of setA) if (setB.has(bg)) intersection++
  const union = setA.size + setB.size - intersection
  return union === 0 ? 0 : intersection / union
}

/**
 * 防污染校验：检查内容是否合法
 * 返回 { valid, reason }
 */
function validateMemoryContent(content: string): { valid: boolean; reason?: string } {
  if (!content || typeof content !== 'string') {
    return { valid: false, reason: '内容为空' }
  }
  const trimmed = content.trim()
  if (trimmed.length < MIN_CONTENT_LENGTH) {
    return { valid: false, reason: `内容过短（< ${MIN_CONTENT_LENGTH} 字符）` }
  }
  const lower = content.toLowerCase()
  for (const marker of POLLUTION_MARKERS) {
    if (lower.includes(marker)) {
      return { valid: false, reason: `包含污染标记：${marker}` }
    }
  }
  // 乱码检测：连续非 ASCII 非 CJK 字符占比 > 50%
  const nonReadable = (content.match(/[^\x00-\x7f\u4e00-\u9fa5，。！？、；：""''（）【】《》]/g) || []).length
  if (content.length > 20 && nonReadable / content.length > 0.5) {
    return { valid: false, reason: '疑似乱码' }
  }
  return { valid: true }
}

/**
 * 截断内容到最大长度
 */
function truncateContent(content: string): string {
  if (content.length > MAX_CONTENT_LENGTH) {
    return content.slice(0, MAX_CONTENT_LENGTH) + '…'
  }
  return content
}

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
  helpfulCredits: number
  harmfulCredits: number
  lastFeedbackAt: Date | null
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
  private dedupInFlight = new Set<string>()
  private forgetInFlight = new Set<string>()

  /**
   * 构建记忆上下文：根据用户最新消息检索相关记忆，组装成系统提示片段
   * 返回空字符串表示无相关记忆
   */
  async buildContext(agentId: string, query: string): Promise<string> {
    return (await this.buildContextWithEvidence(agentId, query)).context
  }

  async buildContextWithEvidence(
    agentId: string,
    query: string
  ): Promise<{ context: string; evidence: MemoryEvidence[] }> {
    if (!query || query.length < 2) return { context: '', evidence: [] }
    try {
      // 并行加载：关键词命中记忆 + 高重要性保底记忆 + 同 tag 共享经验
      const [matched, topMemories, sharedMemories] = await Promise.all([
        this.retrieve(agentId, query, { limit: 5 }),
        db.memory.findMany({
          where: { agentId },
          orderBy: { importance: 'desc' },
          take: 3,
        }) as Promise<MemoryItem[]>,
        this.getSharedExperience(agentId),
      ])

      const matchedIds = new Set(matched.map((m) => m.id))
      const topFallback = topMemories.filter((memory) => !matchedIds.has(memory.id))
      const topIds = new Set(topFallback.map((memory) => memory.id))
      const sharedUnique = sharedMemories.filter(
        (memory) => !matchedIds.has(memory.id) && !topIds.has(memory.id)
      )
      const sharedIds = new Set(sharedUnique.map((s) => s.id))
      const all = [
        ...matched,
        ...topFallback,
        ...sharedUnique,
      ]
      if (all.length === 0) return { context: '', evidence: [] }

      const evidence = normalizeMemoryEvidence([
        ...matched.map((memory, index) => ({
          memoryId: memory.id,
          source: 'memory_match',
          score: Math.pow(0.85, index),
        })),
        ...topFallback.map((memory, index) => ({
          memoryId: memory.id,
          source: 'importance_fallback',
          score: Math.pow(0.85, matched.length + index),
        })),
        ...sharedUnique.map((memory, index) => ({
          memoryId: memory.id,
          source: 'shared_experience',
          score: Math.pow(0.85, matched.length + topFallback.length + index),
        })),
      ])

      const lines = all.map((m, i) => {
        const prefix = sharedIds.has(m.id) ? '[共享经验] ' : ''
        return `${i + 1}. ${prefix}[${m.category}] ${m.summary || m.content.slice(0, 120)}`
      })
      return {
        context: `\n\n## 历史记忆（与当前话题相关）\n${lines.join('\n')}\n`,
        evidence,
      }
    } catch (e) {
      console.error('[localRuntime.memory.buildContext] error:', (e as Error).message)
      return { context: '', evidence: [] }
    }
  }

  /**
   * Shared Selective Memory: 获取同 tag 智能体的高重要性经验记忆
   * 当当前智能体有 tags 时，加载其他共享同一 tag 的智能体的经验记忆
   */
  private async getSharedExperience(
    agentId: string
  ): Promise<MemoryItem[]> {
    try {
      const agent = await db.agent.findUnique({
        where: { id: agentId },
        select: { tags: true },
      })
      if (!agent?.tags) return []

      const tagList = agent.tags.split(',').map((t) => t.trim()).filter(Boolean)
      if (tagList.length === 0) return []

      // 找到 share 同一个 tag 的其他智能体（SQLite 不支持 array containment，用 LIKE）
      const peerAgents = await db.agent.findMany({
        where: {
          id: { not: agentId },
          // 任一个 tag 匹配
          OR: tagList.map((tag) => ({ tags: { contains: tag } })),
        },
        select: { id: true },
      })
      if (peerAgents.length === 0) return []

      const peerIds = peerAgents.map((a) => a.id)

      return (await db.memory.findMany({
        where: {
          agentId: { in: peerIds },
          category: 'experience',
          importance: { gte: 0.6 },
        },
        orderBy: [{ importance: 'desc' }, { lastAccessed: 'desc' }],
        take: 5,
      })) as MemoryItem[]
    } catch {
      return []
    }
  }

  /**
   * 检索记忆：基于关键词 LIKE 查询 + 重要性排序
   * 同时更新 accessCount 和 lastAccessed（访问即强化）
   */
  async retrieve(
    agentId: string,
    query: string,
    opts?: { limit?: number; trackAccess?: boolean }
  ): Promise<MemoryItem[]> {
    const limit = Math.min(opts?.limit ?? 10, 50)
    const normalizedQuery = query.trim().slice(0, 500)
    if (normalizedQuery.length < 2) return []

    const keywords = [...new Set(
      normalizedQuery.match(/[一-鿿]{2,}|[a-zA-Z0-9_.-]{2,}/g) || []
    )].slice(0, 8)
    const searchTerms = [...new Set([
      normalizedQuery.slice(0, 200),
      ...keywords.flatMap((keyword) => {
        if (!/[一-鿿]/.test(keyword) || keyword.length <= 4) return [keyword]
        return Array.from(
          { length: Math.min(keyword.length - 1, 12) },
          (_, index) => keyword.slice(index, index + 2)
        )
      }),
    ])].filter((keyword) => keyword.length >= 2)
    if (searchTerms.length === 0) return []

    const orClauses = [
      ...searchTerms.flatMap((kw) => [
        { content: { contains: kw } },
        { tags: { contains: kw } },
        { summary: { contains: kw } },
      ]),
    ]

    const candidateLimit = Math.min(100, Math.max(limit * 4, 30))
    const items = await db.memory.findMany({
      where: {
        agentId,
        AND: [{ OR: orClauses }],
      },
      orderBy: [{ importance: 'desc' }, { lastAccessed: 'desc' }],
      take: candidateLimit,
    })
    const ranked = hybridRank(
      items.map((item) => ({
        ...item,
        title: '',
        tags: item.tags,
        updatedAt: item.lastAccessed,
        rankingImportance: getFeedbackAdjustedImportance(item.importance, item),
      })),
      normalizedQuery,
      { limit, importanceWeight: 0.75, recencyHalfLifeDays: 30 }
    )

    if (opts?.trackAccess !== false && ranked.length > 0) {
      const now = new Date()
      db.memory
        .updateMany?.({
          where: { id: { in: ranked.map((m) => m.id) }, agentId },
          data: { accessCount: { increment: 1 }, lastAccessed: now },
        })
        .catch(() => {})
    }

    return ranked.map((item) => {
      const { score, rankingImportance, ...memory } = item
      void score
      void rankingImportance
      return memory as MemoryItem
    })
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
   * 防污染：校验内容合法性，截断过长内容
   * 抛出 Error 表示内容被拒绝（调用方可选择 catch 忽略）
   */
  async create(input: MemoryCreateInput): Promise<MemoryItem> {
    // 防污染校验
    const check = validateMemoryContent(input.content)
    if (!check.valid) {
      throw new Error(`记忆内容被拒绝：${check.reason}`)
    }

    const content = truncateContent(input.content)
    const summary = input.summary ? truncateContent(input.summary) : ''

    const memory = await db.memory.create({
      data: {
        agentId: input.agentId,
        type: input.type || 'short_term',
        category: input.category || 'general',
        content,
        summary,
        importance: input.importance ?? 0.5,
        source: input.source || 'manual',
        sourceId: input.sourceId || '',
        tags: input.tags || '',
        metadata: input.metadata || '{}',
      },
    })

    // 按 agentId 合并并发去重与遗忘检查，避免高并发写入下 SQLite 写锁争用
    if (!this.dedupInFlight.has(input.agentId)) {
      this.dedupInFlight.add(input.agentId)
      this.deduplicate(input.agentId)
        .catch(() => {})
        .finally(() => this.dedupInFlight.delete(input.agentId))
    }
    if (!this.forgetInFlight.has(input.agentId)) {
      this.forgetInFlight.add(input.agentId)
      this.forget(input.agentId)
        .catch(() => {})
        .finally(() => this.forgetInFlight.delete(input.agentId))
    }

    return memory as MemoryItem
  }

  /**
   * 去重：合并相似记忆中评分较低的那条
   * 保留 importance 更高的那条，另一条合并到保留项的 metadata.duplicates 中后删除
   * 使用分桶策略将 O(n^2) 降至 O(n*k^2)，其中 k 为每个桶内的平均条目数
   * 返回被合并删除的记忆数量
   */
  async deduplicate(agentId: string): Promise<number> {
    try {
      // 取出该 agent 所有 long_term 记忆（short_term 允许临时重复）
      const memories = await db.memory.findMany({
        where: { agentId, type: 'long_term' },
        orderBy: [{ importance: 'desc' }, { createdAt: 'asc' }],
        select: { id: true, content: true, summary: true, importance: true, metadata: true },
      })

      if (memories.length < 2) return 0

      // 分桶：按内容长度区间分组，仅同桶内比较
      const BUCKET_SIZE = 100
      const buckets = new Map<number, typeof memories>()
      for (const mem of memories) {
        const bucket = Math.floor(mem.content.length / BUCKET_SIZE)
        if (!buckets.has(bucket)) buckets.set(bucket, [])
        buckets.get(bucket)!.push(mem)
      }

      const toDelete: Array<{ id: string; mergeInto: string }> = []
      const kept = new Set<string>()

      for (const bucketMemories of buckets.values()) {
        if (bucketMemories.length < 2) continue
        for (let i = 0; i < bucketMemories.length; i++) {
          if (kept.has(bucketMemories[i].id)) continue
          for (let j = i + 1; j < bucketMemories.length; j++) {
            if (kept.has(bucketMemories[j].id)) continue
            const sim = jaccardSimilarity(bucketMemories[i].content, bucketMemories[j].content)
            if (sim >= DEDUP_SIMILARITY_THRESHOLD) {
              // 保留 importance 更高的（已按 importance desc 排序，所以保留 i）
              toDelete.push({ id: bucketMemories[j].id, mergeInto: bucketMemories[i].id })
              kept.add(bucketMemories[j].id)
            }
          }
        }
      }

      if (toDelete.length === 0) return 0

      // 按 mergeInto 分组批量更新 metadata，再一次性 deleteMany
      const groupedByTarget = new Map<string, string[]>()
      for (const item of toDelete) {
        const list = groupedByTarget.get(item.mergeInto) || []
        list.push(item.id)
        groupedByTarget.set(item.mergeInto, list)
      }

      const memoryById = new Map(memories.map((m) => [m.id, m]))
      await Promise.all(
        Array.from(groupedByTarget.entries()).map(async ([targetId, dupIds]) => {
          const target = memoryById.get(targetId)
          if (!target) return
          let metadata: Record<string, unknown> = {}
          try { metadata = JSON.parse(target.metadata || '{}') } catch {}
          const existingDups = Array.isArray(metadata.duplicates) ? (metadata.duplicates as string[]) : []
          metadata.duplicates = Array.from(new Set([...existingDups, ...dupIds]))
          metadata.lastDedupAt = new Date().toISOString()
          await db.memory.update({
            where: { id: targetId },
            data: { metadata: JSON.stringify(metadata) },
          }).catch(() => {})
        })
      )

      const deleted = await db.memory.deleteMany({
        where: { id: { in: toDelete.map((item) => item.id) } },
      })
      return deleted.count
    } catch (e) {
      console.error('[localRuntime.memory.deduplicate] error:', (e as Error).message)
      return 0
    }
  }

  /**
   * 遗忘：基于重要性 + 时间衰减清理低价值记忆
   * 1. 超过 MEMORY_LIMIT 时，按 importance 升序清理最低价值的
   * 2. 超过 STALE_DAYS 未访问且 importance < 0.5 的，标记为遗忘候选并清理
   * 返回被遗忘的记忆数量
   */
  async forget(agentId: string, opts?: { force?: boolean }): Promise<number> {
    try {
      const count = await db.memory.count({ where: { agentId } })
      let toDeleteIds: string[] = []

      // 动态获取自适应记忆上限（MC 论文核心：容量随复杂度增长）
      let memoryLimit = MEMORY_LIMIT
      try {
        const { getPolicy } = await import('@/lib/memory-growth')
        memoryLimit = getPolicy(agentId).currentMemoryLimit
      } catch {
        // memory-growth 不可用时回退到固定上限
      }

      // 1. 超过上限：按 importance 升序清理（排除检查点和经验）
      if (count > memoryLimit) {
        const overflow = count - memoryLimit + FORGET_BATCH
        const lowValue = await db.memory.findMany({
          where: {
            agentId,
            category: { notIn: ['memory_checkpoint', 'experience'] },
          },
          orderBy: [{ importance: 'asc' }, { lastAccessed: 'asc' }],
          take: overflow,
          select: { id: true },
        })
        toDeleteIds.push(...lowValue.map((m) => m.id))
      }

      // 2. 时间衰减：N 天未访问且 importance < 0.5
      // 仅在 force=true（做梦触发）时执行，避免每次创建记忆都触发
      if (opts?.force) {
        const staleThreshold = new Date(Date.now() - STALE_DAYS * 24 * 60 * 60 * 1000)
        const stale = await db.memory.findMany({
          where: {
            agentId,
            importance: { lt: 0.5 },
            lastAccessed: { lt: staleThreshold },
            category: { notIn: ['memory_checkpoint', 'experience'] },
          },
          select: { id: true },
        })
        toDeleteIds.push(...stale.map((m) => m.id))
      }

      toDeleteIds = [...new Set(toDeleteIds)]
      if (toDeleteIds.length === 0) return 0

      const result = await db.memory.deleteMany({
        where: { id: { in: toDeleteIds } },
      })
      return result.count
    } catch (e) {
      console.error('[localRuntime.memory.forget] error:', (e as Error).message)
      return 0
    }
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

// MemoryModule 实例（提升到 DreamModule 之前，避免循环引用）
const memoryModule = new MemoryModule()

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

      // 记忆治理：做梦时触发强制遗忘 + 去重（清理低价值/重复记忆）
      try {
        const forgottenMore = await memoryModule.forget(agentId, { force: true })
        const deduped = await memoryModule.deduplicate(agentId)
        if (forgottenMore > 0) {
          forgotten += forgottenMore
          summary += `，治理遗忘 ${forgottenMore} 条`
        }
        if (deduped > 0) {
          summary += `，去重 ${deduped} 条`
        }
      } catch {
        // 治理失败不影响做梦主流程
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
  memory: memoryModule,
  dream: new DreamModule(),
  getStats,
}
