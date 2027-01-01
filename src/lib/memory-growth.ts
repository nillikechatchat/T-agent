// ====================================================
// 动态记忆增长 + 稀疏选择性检索
// 借鉴 Google Memory Caching (MC) 论文核心理念：
// 1. 虚拟内存：记忆容量随对话复杂度动态增长，非固定上限
// 2. 检查点分页：将记忆按"页"分组，每页关联一个检查点上下文
// 3. 稀疏选择性检索：检索时先确定需要哪些页，再加载对应内容
// 4. 增量更新：跟踪上轮已加载的记忆，仅注入变化增量
// ====================================================

import { db } from '@/lib/db'
import { createNamedLogger } from '@/lib/logger'

const logger = createNamedLogger('memory-growth')

// 记忆页：对应当前对话某个"检查点"的记忆组
interface MemoryPage {
  id: string
  agentId: string
  conversationId: string
  turnIndex: number
  topicDigest: string
  relevanceScore: number
  memoryIds: string[]
  createdAt: Date
}

// 对话复杂度评估结果
interface ComplexityAssessment {
  score: number
  tier: 'simple' | 'moderate' | 'complex' | 'very_complex'
  metrics: {
    turnCount: number
    toolCallDepth: number
    topicDiversity: number
    memoryReferenceCount: number
    elapsedTimeMinutes: number
  }
}

// 记忆增长策略
interface GrowthPolicy {
  baselineMemoryLimit: number
  currentMemoryLimit: number
  maxMemoryLimit: number
  growthFactor: number
  shrinkThreshold: number
  checkpointInterval: number
  lastRetrievalKey: string | null
  lastLoadedPageIds: string[]
}

// 稀疏检索结果
interface SparseRetrievalResult {
  pages: MemoryPage[]
  memories: Array<{ id: string; content: string; summary: string; category: string; importance: number; tags: string }>
  deltaFromLast: Array<{ id: string; action: 'added' | 'removed' | 'unchanged' }>
  contextText: string
  stats: {
    totalMemoryCount: number
    loadedCount: number
    skippedCount: number
    pageCount: number
    complexityTier: string
  }
}

// 对话复杂度阈值
const COMPLEXITY_THRESHOLDS = {
  simple: { maxScore: 30, memoryMultiplier: 1.0 },
  moderate: { maxScore: 60, memoryMultiplier: 1.5 },
  complex: { maxScore: 85, memoryMultiplier: 2.0 },
  very_complex: { maxScore: Infinity, memoryMultiplier: 3.0 },
} as const

const DEFAULT_BASELINE_MEMORY_LIMIT = 300
const DEFAULT_MAX_MEMORY_LIMIT = 1200
const DEFAULT_CHECKPOINT_INTERVAL = 5
const MAX_POLICY_CACHE_AGENTS = 200
const MAX_IDF_TERMS = 5000

// 全局策略缓存（按 agentId 索引，运行时状态不持久化到 DB）
const globalForMemoryGrowth = globalThis as unknown as {
  __tagentMemoryPolicyCache?: Map<string, GrowthPolicy>
  __tagentIdfCache?: Map<string, { totalDocs: number; termDocs: Map<string, number> }>
}
const policyCache = globalForMemoryGrowth.__tagentMemoryPolicyCache ?? new Map<string, GrowthPolicy>()
const IDF_CACHE = globalForMemoryGrowth.__tagentIdfCache ?? new Map<string, { totalDocs: number; termDocs: Map<string, number> }>()
if (process.env.NODE_ENV !== 'production') {
  globalForMemoryGrowth.__tagentMemoryPolicyCache = policyCache
  globalForMemoryGrowth.__tagentIdfCache = IDF_CACHE
}

export function getPolicy(agentId: string): GrowthPolicy {
  if (!policyCache.has(agentId)) {
    while (policyCache.size >= MAX_POLICY_CACHE_AGENTS) {
      const oldestKey = policyCache.keys().next().value
      if (!oldestKey) break
      policyCache.delete(oldestKey)
    }
    policyCache.set(agentId, {
      baselineMemoryLimit: DEFAULT_BASELINE_MEMORY_LIMIT,
      currentMemoryLimit: DEFAULT_BASELINE_MEMORY_LIMIT,
      maxMemoryLimit: DEFAULT_MAX_MEMORY_LIMIT,
      growthFactor: 1.0,
      shrinkThreshold: 0.5,
      checkpointInterval: DEFAULT_CHECKPOINT_INTERVAL,
      lastRetrievalKey: null,
      lastLoadedPageIds: [],
    })
  }
  return policyCache.get(agentId)!
}

function updatePolicy(agentId: string, updates: Partial<GrowthPolicy>): GrowthPolicy {
  const current = getPolicy(agentId)
  const updated = { ...current, ...updates }
  policyCache.set(agentId, updated)
  return updated
}

function resetPolicy(agentId: string): void {
  policyCache.delete(agentId)
}

function cosineSimilarity(vecA: number[], vecB: number[]): number {
  if (vecA.length === 0 || vecB.length === 0) return 0
  let dot = 0, normA = 0, normB = 0
  for (let i = 0; i < Math.min(vecA.length, vecB.length); i++) {
    dot += vecA[i] * vecB[i]
    normA += vecA[i] * vecA[i]
    normB += vecB[i] * vecB[i]
  }
  const denominator = Math.sqrt(normA) * Math.sqrt(normB)
  return denominator === 0 ? 0 : dot / denominator
}

function updateIdfCache(agentId: string, text: string): void {
  const normalized = text.toLowerCase().replace(/[^\w\u4e00-\u9fff]/g, ' ')
  const words = new Set(normalized.split(/\s+/).filter((w) => w.length > 1))
  if (words.size === 0) return

  let cache = IDF_CACHE.get(agentId)
  if (!cache) {
    while (IDF_CACHE.size >= MAX_POLICY_CACHE_AGENTS) {
      const oldestKey = IDF_CACHE.keys().next().value
      if (!oldestKey) break
      IDF_CACHE.delete(oldestKey)
    }
    cache = { totalDocs: 0, termDocs: new Map() }
    IDF_CACHE.set(agentId, cache)
  }
  cache.totalDocs++
  for (const w of words) {
    if (!cache.termDocs.has(w) && cache.termDocs.size >= MAX_IDF_TERMS) {
      const oldestTerm = cache.termDocs.keys().next().value
      if (oldestTerm) cache.termDocs.delete(oldestTerm)
    }
    cache.termDocs.set(w, (cache.termDocs.get(w) || 0) + 1)
  }
}

function extractKeywordVector(text: string, agentId?: string): number[] {
  const normalized = text.toLowerCase().replace(/[^\w\u4e00-\u9fff]/g, ' ')
  const words = normalized.split(/\s+/).filter((w) => w.length > 1)
  const freq = new Map<string, number>()
  for (const w of words) {
    freq.set(w, (freq.get(w) || 0) + 1)
  }

  const cache = agentId ? IDF_CACHE.get(agentId) : null
  const totalDocs = cache?.totalDocs || 1

  return Array.from(freq.entries()).map(([word, tf]) => {
    if (!cache) return tf
    const docCount = cache.termDocs.get(word) || 1
    const idf = Math.log((totalDocs + 1) / (docCount + 1)) + 1
    return tf * idf
  })
}

function generateRetrievalKey(agentId: string, query: string, turnIndex: number): string {
  const prefix = query.slice(0, 50).replace(/\s+/g, '_')
  return `${agentId}:${turnIndex}:${prefix}`
}

// ====================================================
// 对话复杂度评估
// 根据 ReAct 循环深度、话题广度、时间跨度评估复杂度
// ====================================================
export function assessConversationComplexity(metrics: {
  turnCount?: number
  toolCallDepth?: number
  topicDiversity?: number
  memoryReferenceCount?: number
  elapsedTimeMinutes?: number
}): ComplexityAssessment {
  const turnCount = metrics.turnCount ?? 0
  const toolCallDepth = metrics.toolCallDepth ?? 0
  const topicDiversity = metrics.topicDiversity ?? 1
  const memoryReferenceCount = metrics.memoryReferenceCount ?? 0
  const elapsedTimeMinutes = metrics.elapsedTimeMinutes ?? 0

  const score =
    Math.min(turnCount * 3, 30) +
    Math.min(toolCallDepth * 5, 25) +
    Math.min(topicDiversity * 10, 20) +
    Math.min(memoryReferenceCount * 2, 15) +
    Math.min(elapsedTimeMinutes * 1.5, 10)

  let tier: ComplexityAssessment['tier'] = 'simple'
  for (const [key, val] of Object.entries(COMPLEXITY_THRESHOLDS)) {
    if (score <= val.maxScore) {
      tier = key as ComplexityAssessment['tier']
      break
    }
  }

  return { score, tier, metrics: { turnCount, toolCallDepth, topicDiversity, memoryReferenceCount, elapsedTimeMinutes } }
}

// ====================================================
// 自适应记忆容量管理（MC 论文核心：动态增长）
// ====================================================
export async function adaptMemoryCapacity(agentId: string, complexity: ComplexityAssessment, conversationId?: string): Promise<{ previousLimit: number; newLimit: number; tier: string }> {
  const policy = getPolicy(agentId)
  const previousLimit = policy.currentMemoryLimit
  const multiplier = COMPLEXITY_THRESHOLDS[complexity.tier].memoryMultiplier

  const newLimit = Math.round(
    Math.min(
      policy.baselineMemoryLimit * multiplier,
      policy.maxMemoryLimit
    )
  )

  const updatedPolicy: Partial<GrowthPolicy> = {
    currentMemoryLimit: newLimit,
    growthFactor: multiplier,
  }

  if (complexity.tier === 'simple') {
    updatedPolicy.shrinkThreshold = Math.min(policy.shrinkThreshold + 0.1, 1.0)
  }

  updatePolicy(agentId, updatedPolicy)

  logger.info('记忆容量自适应调整', {
    agentId,
    previousLimit,
    newLimit,
    tier: complexity.tier,
    score: complexity.score,
    multiplier,
  })

  // 持久化 MemoryGrowthLog 和 Conversation.complexityTier（异步不阻塞）
  Promise.allSettled([
    db.memoryGrowthLog.create({
      data: {
        agentId,
        conversationId: conversationId || '',
        previousLimit,
        newLimit,
        complexityTier: complexity.tier,
        complexityScore: complexity.score,
        trigger: 'auto',
      },
    }).catch(() => {}),
    conversationId ? db.conversation.update({
      where: { id: conversationId },
      data: { complexityTier: complexity.tier },
    }).catch(() => {}) : Promise.resolve(),
  ]).catch(() => {})

  return { previousLimit, newLimit, tier: complexity.tier }
}

// ====================================================
// 记忆检查点分页（替代固定上限，按"页"组织记忆）
// ====================================================
export async function createMemoryCheckpoint(params: {
  agentId: string
  conversationId: string
  turnIndex: number
  topicDigest: string
  memoryIds: string[]
}): Promise<MemoryPage | null> {
  try {
    // 如果未显式传入 memoryIds，自动查询此会话最近的记忆 ID
    let resolvedMemoryIds = params.memoryIds
    if (resolvedMemoryIds.length === 0) {
      const recentMemories = await db.memory.findMany({
        where: {
          agentId: params.agentId,
          category: { notIn: ['memory_checkpoint'] },
        },
        select: { id: true },
        orderBy: { lastAccessed: 'desc' },
        take: 50,
      })
      resolvedMemoryIds = recentMemories.map((m) => m.id)
    }

    const page: MemoryPage = {
      id: `mc_${params.agentId}_${params.conversationId}_${params.turnIndex}`,
      agentId: params.agentId,
      conversationId: params.conversationId,
      turnIndex: params.turnIndex,
      topicDigest: params.topicDigest.slice(0, 200),
      relevanceScore: 1.0,
      memoryIds: resolvedMemoryIds,
      createdAt: new Date(),
    }

    // 使用 DB 的 Memory 表存储检查点元数据（category=memory_checkpoint）
    const existing = await db.memory.findFirst({
      where: {
        agentId: params.agentId,
        category: 'memory_checkpoint',
        sourceId: params.conversationId,
        summary: `turn_${params.turnIndex}`,
      },
      select: { id: true },
    })

    if (existing) {
      await db.memory.update({
        where: { id: existing.id },
        data: {
          content: JSON.stringify(page),
          lastAccessed: new Date(),
        },
      })
    } else {
      await db.memory.create({
        data: {
          agentId: params.agentId,
          type: 'short_term',
          category: 'memory_checkpoint',
          content: JSON.stringify(page),
          summary: `turn_${params.turnIndex}`,
          importance: 0.5,
          source: 'checkpoint',
          sourceId: params.conversationId,
          tags: `topic:${params.topicDigest.slice(0, 30)}`,
        },
      })
    }

    return page
  } catch (e) {
    logger.error('创建记忆检查点失败', { error: (e as Error).message })
    return null
  }
}

async function loadPageMemories(page: MemoryPage, capacityLimit: number): Promise<SparseRetrievalResult['memories']> {
  if (page.memoryIds.length === 0) return []

  const memories = await db.memory.findMany({
    where: {
      id: { in: page.memoryIds },
      type: { not: 'short_term' },
    },
    select: {
      id: true,
      content: true,
      summary: true,
      category: true,
      importance: true,
      tags: true,
    },
    orderBy: { importance: 'desc' },
    take: capacityLimit,
  })

  return memories.map((m) => ({
    id: m.id,
    content: m.content,
    summary: m.summary || '',
    category: m.category,
    importance: m.importance,
    tags: m.tags,
  }))
}

// ====================================================
// 增量差异计算：仅返回本轮新增/移除的记忆
// 避免每次全量构建上下文
// ====================================================
function computeMemoryDelta(
  currentIds: Set<string>,
  previousIds: Set<string>
): SparseRetrievalResult['deltaFromLast'] {
  const delta: SparseRetrievalResult['deltaFromLast'] = []

  for (const id of currentIds) {
    if (!previousIds.has(id)) {
      delta.push({ id, action: 'added' })
    } else {
      delta.push({ id, action: 'unchanged' })
    }
  }
  for (const id of previousIds) {
    if (!currentIds.has(id)) {
      delta.push({ id, action: 'removed' })
    }
  }

  return delta
}

// ====================================================
// 主入口：构建稀疏选择性检索的上下文
// ====================================================
export async function buildGrowingMemoryContext(params: {
  agentId: string
  conversationId: string
  query: string
  turnIndex: number
  existingCheckpoints?: MemoryPage[]
}): Promise<SparseRetrievalResult> {
  const { agentId, conversationId, query, turnIndex, existingCheckpoints } = params
  const policy = getPolicy(agentId)

  // 获取所有相关检查点页
  let pages = existingCheckpoints || []
  if (pages.length === 0) {
    const checkpointRecords = await db.memory.findMany({
      where: {
        agentId,
        category: 'memory_checkpoint',
        sourceId: conversationId,
      },
      select: { content: true, id: true },
      orderBy: { createdAt: 'asc' },
    })

    pages = checkpointRecords
      .map((r) => {
        try { return JSON.parse(r.content) as MemoryPage } catch { return null }
      })
      .filter((p): p is MemoryPage => p !== null)
  }

  // 稀疏选择性检索：只加载相关页中的记忆
  // 预热 IDF 缓存以提升检索精度
  for (const page of pages) {
    updateIdfCache(agentId, page.topicDigest)
  }
  const queryVec = extractKeywordVector(query, agentId)

  // 按 topic 相似度排序页面
  const scoredPages = pages.map((page) => {
    const pageVec = extractKeywordVector(page.topicDigest, agentId)
    return {
      ...page,
      relevanceScore: cosineSimilarity(queryVec, pageVec),
    }
  }).sort((a, b) => b.relevanceScore - a.relevanceScore)

  // 根据容量限制选择页面
  const pageCapacity = Math.min(
    Math.ceil(policy.currentMemoryLimit / 50),
    scoredPages.length
  )
  const selectedPages = scoredPages.slice(0, pageCapacity)

  // 加载选中页的记忆
  const memoriesPerPage = Math.ceil(policy.currentMemoryLimit / Math.max(selectedPages.length, 1))
  const allMemories: SparseRetrievalResult['memories'] = []
  const memoryIdSet = new Set<string>()

  for (const page of selectedPages) {
    const pageMems = await loadPageMemories(page, memoriesPerPage)
    for (const mem of pageMems) {
      if (!memoryIdSet.has(mem.id) && allMemories.length < policy.currentMemoryLimit) {
        allMemories.push(mem)
        memoryIdSet.add(mem.id)
      }
    }
  }

  // 如果页面不够，补充当前 agent 的最高重要性记忆
  if (allMemories.length < policy.baselineMemoryLimit) {
    const fillCount = policy.baselineMemoryLimit - allMemories.length
    const fillMemories = await db.memory.findMany({
      where: {
        agentId,
        type: { not: 'short_term' },
        category: { not: 'memory_checkpoint' },
        id: { notIn: Array.from(memoryIdSet) },
      },
      select: {
        id: true,
        content: true,
        summary: true,
        category: true,
        importance: true,
        tags: true,
      },
      orderBy: { importance: 'desc' },
      take: fillCount,
    })
    for (const mem of fillMemories) {
      if (!memoryIdSet.has(mem.id)) {
        allMemories.push({
          id: mem.id,
          content: mem.content,
          summary: mem.summary || '',
          category: mem.category,
          importance: mem.importance,
          tags: mem.tags,
        })
        memoryIdSet.add(mem.id)
      }
    }
  }

  // 计算增量差异
  const previousIds = new Set(policy.lastLoadedPageIds)
  const delta = computeMemoryDelta(memoryIdSet, previousIds)

  // 更新时间戳和缓存
  const retrievalKey = generateRetrievalKey(agentId, query, turnIndex)
  updatePolicy(agentId, {
    lastRetrievalKey: retrievalKey,
    lastLoadedPageIds: Array.from(memoryIdSet),
  })

  // 构建上下文文本
  const contextText = allMemories.length > 0
    ? `\n\n## 历史记忆（对话跨度: ${turnIndex}轮, 复杂度: ${policy.growthFactor > 2 ? '高' : policy.growthFactor > 1.5 ? '中等' : '标准'}）\n${allMemories.map((m, i) => `${i + 1}. [${m.category}] ${m.summary || m.content.slice(0, 120)}`).join('\n')}\n`
    : ''

  // 获取总记忆计数
  const totalMemoryCount = await db.memory.count({
    where: { agentId, type: { not: 'short_term' } },
  })

  logger.info('稀疏选择性检索完成', {
    agentId,
    pageCount: selectedPages.length,
    loadedCount: allMemories.length,
    skippedCount: totalMemoryCount - allMemories.length,
    deltaCount: delta.filter((d) => d.action !== 'unchanged').length,
  })

  return {
    pages: selectedPages,
    memories: allMemories,
    deltaFromLast: delta,
    contextText,
    stats: {
      totalMemoryCount,
      loadedCount: allMemories.length,
      skippedCount: totalMemoryCount - allMemories.length,
      pageCount: selectedPages.length,
      complexityTier: policy.growthFactor > 2 ? 'complex' : 'standard',
    },
  }
}

// ====================================================
// 简化版：快速构建上下文（无检查点，适用于简单场景）
// 使用自适应容量而非固定 LIMIT
// ====================================================
export async function buildAdaptiveMemoryContext(
  agentId: string,
  query: string
): Promise<string> {
  if (!query || query.length < 2) return ''

  try {
    const policy = getPolicy(agentId)
    const limit = policy.currentMemoryLimit

    const matched = await db.memory.findMany({
      where: {
        agentId,
        type: { not: 'short_term' },
        category: { not: 'memory_checkpoint' },
        content: { contains: query.slice(0, 30) },
      },
      select: {
        id: true,
        content: true,
        summary: true,
        category: true,
        importance: true,
        tags: true,
      },
      orderBy: { importance: 'desc' },
      take: limit,
    })

    // 补充高重要性记忆
    if (matched.length < Math.min(limit, 8)) {
      const matchedIds = new Set(matched.map((m) => m.id))
      const topMemories = await db.memory.findMany({
        where: {
          agentId,
          type: { not: 'short_term' },
          category: { not: 'memory_checkpoint' },
          id: { notIn: Array.from(matchedIds) },
        },
        select: {
          id: true,
          content: true,
          summary: true,
          category: true,
          importance: true,
          tags: true,
        },
        orderBy: { importance: 'desc' },
        take: Math.min(limit - matched.length, 5),
      })
      matched.push(...topMemories)
    }

    if (matched.length === 0) return ''

    const lines = matched.map((m, i) =>
      `${i + 1}. [${m.category}] ${m.summary || m.content.slice(0, 120)}`
    )
    return `\n\n## 历史记忆（与当前话题相关，容量: ${limit}）\n${lines.join('\n')}\n`
  } catch (e) {
    logger.error('自适应记忆上下文构建失败', { error: (e as Error).message })
    return ''
  }
}

// ====================================================
// 辅助函数：推断当前对话轮次（从已有消息或检查点计算）
// ====================================================
export async function inferTurnIndex(conversationId: string): Promise<number> {
  try {
    const checkpointCount = await db.memory.count({
      where: {
        category: 'memory_checkpoint',
        sourceId: conversationId,
      },
    })
    return checkpointCount + 1
  } catch {
    return 1
  }
}

// ====================================================
// 导出重置函数（对话结束时清理运行时状态）
// ====================================================
export { resetPolicy as resetMemoryGrowthState }

// 清理陈旧检查点（保留最近 N 个，避免无限增长）
export async function cleanupStaleCheckpoints(conversationId: string, retainCount: number = 30): Promise<number> {
  try {
    const checkpoints = await db.memory.findMany({
      where: {
        category: 'memory_checkpoint',
        sourceId: conversationId,
      },
      select: { id: true },
      orderBy: { createdAt: 'desc' },
    })
    if (checkpoints.length <= retainCount) return 0

    const toDelete = checkpoints.slice(retainCount)
    await db.memory.deleteMany({
      where: { id: { in: toDelete.map((c) => c.id) } },
    })
    logger.info('清理陈旧记忆检查点', { conversationId, deletedCount: toDelete.length })
    return toDelete.length
  } catch (e) {
    logger.error('陈旧检查点清理失败', { error: (e as Error).message })
    return 0
  }
}

// 清理所有会话中超出保留数量的陈旧检查点，返回删除总数。
export async function cleanupAllStaleCheckpoints(retainCount: number = 30): Promise<number> {
  try {
    const rows = await db.memory.findMany({
      where: { category: 'memory_checkpoint' },
      select: { id: true, sourceId: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    })
    const grouped = new Map<string, Array<{ id: string; createdAt: Date }>>()
    for (const row of rows) {
      const list = grouped.get(row.sourceId) ?? []
      list.push({ id: row.id, createdAt: row.createdAt })
      grouped.set(row.sourceId, list)
    }
    const idsToDelete: string[] = []
    for (const list of grouped.values()) {
      if (list.length > retainCount) {
        idsToDelete.push(...list.slice(retainCount).map((item) => item.id))
      }
    }
    if (idsToDelete.length === 0) return 0
    const result = await db.memory.deleteMany({ where: { id: { in: idsToDelete } } })
    logger.info('清理全局陈旧记忆检查点', { deletedCount: result.count })
    return result.count
  } catch (e) {
    logger.error('全局陈旧检查点清理失败', { error: (e as Error).message })
    return 0
  }
}
