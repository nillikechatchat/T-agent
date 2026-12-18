// ====================================================
// 知识库业务逻辑层
// 提供：列表查询、详情、创建、更新、删除、搜索、上下文构建
// 用于 API 路由与智能体检索增强（RAG）
// ====================================================

import { db } from '@/lib/db'

// 创建知识库条目时的输入类型
export interface CreateKnowledgeInput {
  title: string
  description?: string
  category?: string // general/news/paper/note/ai-evolution
  tags?: string
  content: string
  source?: string // manual/upload/api
  sourceUrl?: string
  agentId?: string
  createdBy?: string // 创建者用户 ID（用于用户隔离）
}

// 更新知识库条目时的输入类型（所有字段可选）
export interface UpdateKnowledgeInput {
  title?: string
  description?: string
  category?: string
  tags?: string
  content?: string
  source?: string
  sourceUrl?: string
  status?: string // active/archived
  agentId?: string
}

// 列表查询参数
export interface ListKnowledgeParams {
  agentId?: string
  category?: string
  search?: string
  status?: string
  page?: number
  pageSize?: number
  createdByFilter?: Array<Record<string, unknown>>
}

// 计算字数：中文按字计算，整体取字符数
function computeWordCount(content: string): number {
  if (!content) return 0
  // 去除 markdown 标记符号后计算字符数（粗略）
  const text = content
    .replace(/```[\s\S]*?```/g, '') // 移除代码块
    .replace(/`[^`]*`/g, '') // 移除行内代码
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '') // 移除图片
    .replace(/\[[^\]]*\]\([^)]*\)/g, '$1') // 链接保留文字
    .replace(/[#>*_~\-]/g, '') // 移除 markdown 符号
    .replace(/\s+/g, '') // 移除空白
  return text.length
}

// 生成摘要：取 content 前 200 字符（去除 markdown 符号）
function computeSummary(content: string): string {
  if (!content) return ''
  const text = content
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_~\-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return text.slice(0, 200)
}

// ====================================================
// 列出知识库条目（支持分类筛选与搜索）
// ====================================================
export async function listKnowledge(params: ListKnowledgeParams = {}) {
  const { agentId, category, search, status, page, pageSize, createdByFilter } = params
  const where: Record<string, unknown> = {}
  if (agentId) {
    where.OR = [{ agentId }, { agentId: null }]
  }
  if (category && category !== 'all') {
    where.category = category
  }
  if (status) {
    where.status = status
  } else {
    where.status = 'active'
  }

  const andConditions: Record<string, unknown>[] = []
  if (search && search.trim()) {
    const q = search.trim()
    andConditions.push({
      OR: [
        { title: { contains: q } },
        { description: { contains: q } },
        { content: { contains: q } },
        { tags: { contains: q } },
        { summary: { contains: q } },
      ],
    })
  }
  if (createdByFilter && createdByFilter.length > 0) {
    andConditions.push({ OR: createdByFilter })
  }
  if (andConditions.length > 0) {
    where.AND = andConditions
  }

  const take = pageSize && pageSize > 0 ? pageSize : 20
  const skip = page && page > 0 ? (page - 1) * take : 0

  const [items, total] = await Promise.all([
    db.knowledgeBase.findMany({
      where,
      orderBy: { updatedAt: 'desc' },
      take,
      skip,
    }),
    db.knowledgeBase.count({ where }),
  ])
  return { items, total, page: page || 1, pageSize: take }
}

// ====================================================
// 获取单条知识库详情
// ====================================================
export async function getKnowledge(id: string) {
  return db.knowledgeBase.findUnique({ where: { id } })
}

// ====================================================
// 创建知识库条目（自动计算 wordCount 和 summary）
// ====================================================
export async function createKnowledge(data: CreateKnowledgeInput) {
  const content = data.content || ''
  const item = await db.knowledgeBase.create({
    data: {
      title: data.title,
      description: data.description || '',
      category: data.category || 'general',
      tags: data.tags || '',
      content,
      summary: computeSummary(content),
      source: data.source || 'manual',
      sourceUrl: data.sourceUrl || null,
      wordCount: computeWordCount(content),
      status: 'active',
      agentId: data.agentId || null,
      createdBy: data.createdBy || '',
    },
  })
  return item
}

// ====================================================
// 更新知识库条目
// ====================================================
export async function updateKnowledge(id: string, data: UpdateKnowledgeInput) {
  // 若 content 变更，重新计算 wordCount 与 summary
  const updateData: Record<string, unknown> = {}
  if (data.title !== undefined) updateData.title = data.title
  if (data.description !== undefined) updateData.description = data.description
  if (data.category !== undefined) updateData.category = data.category
  if (data.tags !== undefined) updateData.tags = data.tags
  if (data.source !== undefined) updateData.source = data.source
  if (data.sourceUrl !== undefined) updateData.sourceUrl = data.sourceUrl || null
  if (data.status !== undefined) updateData.status = data.status
  if (data.agentId !== undefined) updateData.agentId = data.agentId || null
  if (data.content !== undefined) {
    updateData.content = data.content
    updateData.wordCount = computeWordCount(data.content)
    updateData.summary = computeSummary(data.content)
  }

  return db.knowledgeBase.update({
    where: { id },
    data: updateData,
  })
}

// ====================================================
// 删除知识库条目
// ====================================================
export async function deleteKnowledge(id: string) {
  return db.knowledgeBase.delete({ where: { id } })
}

// ====================================================
// 搜索知识库（用于智能体调用）
// 返回匹配度较高的条目列表（按更新时间倒序）
// 传 agentId 时按门禁规则只查当前 agent 专属 + 全局共享，避免泄露其他 agent 私有知识
// ====================================================
export async function searchKnowledge(query: string, limit: number = 5, agentId?: string) {
  if (!query || !query.trim()) return []
  const q = query.trim()

  // 关键词匹配条件（title/description/content/tags/summary）
  const keywordConditions = [
    { title: { contains: q } },
    { description: { contains: q } },
    { content: { contains: q } },
    { tags: { contains: q } },
    { summary: { contains: q } },
  ]
  const keywords = [...new Set(q.match(/[一-鿿]{2,}|[a-zA-Z0-9_.-]{2,}/g) || [])].slice(0, 6)
  for (const keyword of keywords) {
    if (keyword === q) continue
    keywordConditions.push(
      { title: { contains: keyword } },
      { content: { contains: keyword } },
      { tags: { contains: keyword } },
      { summary: { contains: keyword } },
    )
  }
  const chineseTerms = [...new Set(
    (q.match(/[一-鿿]{3,}/g) || [])
      .flatMap((phrase) => Array.from(
        { length: Math.max(0, phrase.length - 1) },
        (_, index) => phrase.slice(index, index + 2)
      ))
      .filter((term) => term !== q)
  )].slice(0, 12)
  for (const term of chineseTerms) {
    keywordConditions.push(
      { title: { contains: term } },
      { content: { contains: term } },
      { tags: { contains: term } },
      { summary: { contains: term } },
    )
  }

  // 按门禁规则：传了 agentId 时只查当前 agent 专属 + 全局共享（agentId=null），
  // 未传 agentId 时退回全局搜索（保持向后兼容）
  const where = agentId
    ? {
        status: 'active',
        AND: [
          { OR: [{ agentId }, { agentId: null }] },
          { OR: keywordConditions },
        ],
      }
    : {
        status: 'active',
        OR: keywordConditions,
      }

  const items = await db.knowledgeBase.findMany({
    where,
    orderBy: { updatedAt: 'desc' },
    take: Math.max(20, Math.min(limit * 4, 100)),
  })
  return items
}

// ====================================================
// 为智能体构建知识库上下文
// 根据 agentId 关联的文档 + 查询匹配的文档，拼接成上下文字符串
// 用于注入到智能体的 system prompt 中实现 RAG 检索增强
// ====================================================
export async function buildKnowledgeContext(agentId: string, query: string): Promise<string> {
  const q = query.trim()

  // 并行加载：agent 专属条目 + 关键词检索（专属 + 全局共享）+ 同 tag 共享知识
  const [agentItems, searchItems, sharedItems] = await Promise.all([
    db.knowledgeBase.findMany({
      where: {
        agentId,
        status: 'active',
      },
      orderBy: { updatedAt: 'desc' },
      take: 10,
    }),
    q ? searchKnowledge(q, 5, agentId) : Promise.resolve([]),
    getSharedKnowledge(agentId),
  ])

  // 4. 合并去重（按 id）
  const seen = new Set<string>()
  const merged: Array<{
    id: string
    title: string
    category: string
    content: string
    summary: string
    tags: string
  }> = []
  for (const item of [...agentItems, ...searchItems, ...sharedItems]) {
    if (seen.has(item.id)) continue
    seen.add(item.id)
    merged.push({
      id: item.id,
      title: item.title,
      category: item.category,
      content: item.content,
      summary: item.summary,
      tags: item.tags,
    })
  }

  if (merged.length === 0) return ''

  const sharedIds = new Set(sharedItems.map((s) => s.id))
  // 5. 拼接成上下文字符串
  const parts = merged.map((item, idx) => {
    const shared = sharedIds.has(item.id)
    const header = `## ${shared ? '[共享] ' : ''}知识条目 ${idx + 1}：${item.title}`
    const meta = `分类：${item.category}${item.tags ? ` | 标签：${item.tags}` : ''}`
    const body = item.content || item.summary || '（无内容）'
    return `${header}\n${meta}\n\n${body}`
  })

  return `以下是从知识库中检索到的相关资料，供你回答问题时参考：\n\n${parts.join('\n\n---\n\n')}`
}

/**
 * Shared Selective Memory: 获取同 tag 智能体的知识库条目
 * 当当前智能体有 tags 时，加载其他共享同一 tag 的智能体的知识库条目
 */
async function getSharedKnowledge(agentId: string) {
  try {
    const agent = await db.agent.findUnique({
      where: { id: agentId },
      select: { tags: true },
    })
    if (!agent?.tags) return []

    const tagList = agent.tags.split(',').map((t) => t.trim()).filter(Boolean)
    if (tagList.length === 0) return []

    const peerAgents = await db.agent.findMany({
      where: {
        id: { not: agentId },
        OR: tagList.map((tag) => ({ tags: { contains: tag } })),
      },
      select: { id: true },
    })
    if (peerAgents.length === 0) return []

    const peerIds = peerAgents.map((a) => a.id)

    return db.knowledgeBase.findMany({
      where: {
        agentId: { in: peerIds },
        status: 'active',
      },
      orderBy: { updatedAt: 'desc' },
      take: 5,
    })
  } catch {
    return []
  }
}
