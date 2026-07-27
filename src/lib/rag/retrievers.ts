// ====================================================
// 多源检索器实现
// 每个 Retriever 统一接口，返回 RetrievalResult[]
// 知识库 / 记忆 / 网页搜索 / 代码库
// ====================================================

import { searchKnowledge } from '@/lib/knowledge'

export interface RetrievalResult {
  source: 'knowledge_base' | 'memory' | 'web_search' | 'codebase'
  content: string
  relevance: number
  citation: string
  metadata: Record<string, unknown>
}

export interface Retriever {
  readonly type: RetrievalResult['source']
  search(agentId: string, query: string, limit: number): Promise<RetrievalResult[]>
}

// ====================================================
// 知识库检索器（BM25-style 关键词匹配）
// ====================================================
export class KnowledgeBaseRetriever implements Retriever {
  readonly type = 'knowledge_base' as const

  async search(agentId: string, query: string, limit: number): Promise<RetrievalResult[]> {
    const results = await searchKnowledge(query, limit, agentId)

    return results.slice(0, limit).map((item, i) => {
      const relevance = this.scoreRelevance(item.title || '', item.content || '', query)
      return {
        source: 'knowledge_base' as const,
        content: `[${item.title || '知识条目'}]\n${(item.content || '').slice(0, 2000)}`,
        relevance: Math.min(relevance, 1),
        citation: `#kb:${item.id}`,
        metadata: {
          id: item.id,
          title: item.title,
          category: item.category,
          tags: item.tags,
          wordCount: item.wordCount,
          createdAt: item.createdAt,
          updatedAt: item.updatedAt,
          rank: i + 1,
        },
      }
    })
  }

  private scoreRelevance(title: string, content: string, query: string): number {
    const keywords = query.toLowerCase().split(/\s+/).filter(Boolean)
    if (keywords.length === 0) return 0.3

    let hits = 0
    const titleLower = title.toLowerCase()
    const contentLower = content.toLowerCase().slice(0, 3000)
    const fullText = titleLower + ' ' + contentLower

    for (const kw of keywords) {
      if (titleLower.includes(kw)) hits += 2
      if (contentLower.includes(kw)) hits += 1
    }

    const density = hits / (keywords.length * 3)
    const bm25Bonus = Math.min(fullText.length / 1000, 1) * 0.2

    return Math.min(density + bm25Bonus, 1)
  }
}

// ====================================================
// 记忆检索器（关键词 + 重要性加权 + 时间衰减）
// ====================================================
export class MemoryRetriever implements Retriever {
  readonly type = 'memory' as const

  async search(agentId: string, query: string, limit: number): Promise<RetrievalResult[]> {
    const { localRuntime } = await import('@/lib/local-runtime')
    const runtime = localRuntime
    const memories = await runtime.memory.retrieve(agentId, query)

    return memories.slice(0, limit).map((m, i) => {
      const age = Date.now() - new Date(m.lastAccessed || m.createdAt).getTime()
      const timeDecay = Math.max(0.5, 1 - age / (30 * 86400_000))
      const relevance = ((m.importance || 0.5) * 0.6 + this.matchScore(m, query) * 0.4) * timeDecay

      return {
        source: 'memory' as const,
        content: m.content || m.summary || '',
        relevance: Math.min(relevance, 1),
        citation: `#mem:${m.id}`,
        metadata: {
          id: m.id,
          type: m.type,
          category: m.category,
          importance: m.importance,
          tags: m.tags,
          accessCount: m.accessCount,
          createdAt: m.createdAt,
          lastAccessed: m.lastAccessed,
          timeDecay,
          rank: i + 1,
        },
      }
    })
  }

  private matchScore(memory: { content?: string; summary?: string; tags?: string }, query: string): number {
    const text = ((memory.content || '') + ' ' + (memory.summary || '') + ' ' + (memory.tags || '')).toLowerCase()
    const keywords = query.toLowerCase().split(/\s+/).filter(Boolean)
    if (keywords.length === 0) return 0.5
    let hits = 0
    for (const kw of keywords) {
      if (text.includes(kw)) hits++
    }
    return hits / keywords.length
  }
}

// ====================================================
// 网页搜索检索器（预留，依赖 websearch_search MCP 工具）
// ====================================================
export class WebSearchRetriever implements Retriever {
  readonly type = 'web_search' as const
  private enabled = false

  constructor(enabled?: boolean) {
    this.enabled = enabled || !!process.env.ENABLE_WEB_SEARCH
  }

  async search(_agentId: string, _query: string, _limit: number): Promise<RetrievalResult[]> {
    if (!this.enabled) return []

    try {
      // 网页搜索需要外部 API 支持，当前返回空
      // 后续可接入 DuckDuckGo / Bing / SerpAPI
      return []
    } catch {
      return []
    }
  }
}

// ====================================================
// 代码库检索器（工作空间文件 grep）
// ====================================================
export class CodebaseRetriever implements Retriever {
  readonly type = 'codebase' as const
  private workspaceRoot = '/workspace'

  constructor(root?: string) {
    if (root) this.workspaceRoot = root
  }

  async search(_agentId: string, query: string, limit: number): Promise<RetrievalResult[]> {
    try {
      const { execSync } = await import('child_process')
      // 拒绝含 shell 元字符的查询，防命令注入
      const safeQuery = query.replace(/[^a-zA-Z0-9\u4e00-\u9fff _\-.:/\\{}()[\]=+*?|&!~@#%^,;']+/g, ' ').trim()
      if (!safeQuery) return []
      const escaped = safeQuery.replace(/'/g, "'\\''")
      const result = execSync(
        `grep -rni -m ${limit} -e '${escaped}' '${this.workspaceRoot}/src/' 2>/dev/null || true`,
        { encoding: 'utf-8', timeout: 5000, maxBuffer: 1024 * 1024 }
      ).trim() || ''

      const lines = result.trim().split('\n').filter(Boolean).slice(0, limit)
      return lines.map((line, i) => {
        const colonIdx = line.indexOf(':')
        const filePart = line.slice(0, colonIdx)
        const contentPart = line.slice(colonIdx + 1)
        const secondColon = contentPart.indexOf(':')
        const lineNum = secondColon >= 0 ? contentPart.slice(0, secondColon) : '?'
        const snippet = secondColon >= 0 ? contentPart.slice(secondColon + 1) : contentPart

        return {
          source: 'codebase' as const,
          content: `${filePart}:${lineNum}\n  ${snippet.slice(0, 500)}`,
          relevance: 1 - i * 0.1,
          citation: `#code:${filePart}:${lineNum}`,
          metadata: { file: filePart, line: parseInt(lineNum), rank: i + 1 },
        }
      })
    } catch {
      return []
    }
  }
}

// ====================================================
// 注册表：按名称获取检索器
// ====================================================
const retrievers = new Map<string, Retriever>()

export function registerRetriever(retriever: Retriever): void {
  retrievers.set(retriever.type, retriever)
}

export function getRetriever(type: string): Retriever | undefined {
  return retrievers.get(type)
}

export function getEnabledRetrievers(types: string[]): Retriever[] {
  return types
    .map(t => retrievers.get(t))
    .filter((r): r is Retriever => r !== undefined)
}

registerRetriever(new KnowledgeBaseRetriever())
registerRetriever(new MemoryRetriever())
registerRetriever(new WebSearchRetriever())
registerRetriever(new CodebaseRetriever())
