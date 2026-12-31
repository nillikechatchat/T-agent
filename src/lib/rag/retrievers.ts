// ====================================================
// 多源检索器实现
// 每个 Retriever 统一接口，返回 RetrievalResult[]
// 知识库 / 记忆 / 网页搜索 / 代码库
// ====================================================

import { searchKnowledge } from '@/lib/knowledge'
import { hybridRank } from '@/lib/rag/hybrid-search'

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
    const candidates = await searchKnowledge(query, limit, agentId)
    if (candidates.length === 0) return []

    const ranked = hybridRank(
      candidates.map((item) => ({
        id: item.id,
        title: item.title || '',
        tags: item.tags || '',
        content: item.content || '',
        updatedAt: item.updatedAt,
        raw: item,
      })),
      query,
      { limit }
    )

    const maxBm25Score = ranked.reduce((max, entry) => Math.max(max, entry.score), 0)
    return ranked.slice(0, limit).map((entry, i) => {
      const item = entry.raw
      const fallbackRelevance = this.scoreRelevance(item.title || '', item.content || '', query)
      const bm25Relevance = maxBm25Score > 0 ? Math.min(1, entry.score / maxBm25Score) : 0
      const relevance = Math.max(fallbackRelevance * 0.4 + bm25Relevance * 0.6, fallbackRelevance)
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
          hybridScore: entry.score,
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
    const memories = await runtime.memory.retrieve(agentId, query, { trackAccess: false })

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
// 网页搜索检索器（Tavily / Brave / Serper / DuckDuckGo 自动回退）
// ====================================================
export class WebSearchRetriever implements Retriever {
  readonly type = 'web_search' as const
  private enabled = false

  constructor(enabled?: boolean) {
    const hasProviderKey = Boolean(
      process.env.TAVILY_API_KEY ||
      process.env.BRAVE_API_KEY ||
      process.env.SERPER_API_KEY ||
      process.env.WEB_SEARCH_PROVIDER
    )
    this.enabled = enabled ?? (hasProviderKey || process.env.ENABLE_WEB_SEARCH === '1')
  }

  async search(_agentId: string, query: string, limit: number): Promise<RetrievalResult[]> {
    if (!this.enabled) return []

    try {
      const { searchWeb } = await import('@/lib/web-search')
      const results = await searchWeb(query, { limit })
      return results.map((result, index) => ({
        source: 'web_search' as const,
        content: `[${result.title}]\n${result.snippet}`,
        relevance: Math.max(0.5, 1 - index * 0.08),
        citation: result.url,
        metadata: {
          title: result.title,
          url: result.url,
          provider: result.source,
          rank: index + 1,
        },
      }))
    } catch {
      return []
    }
  }
}

// ====================================================
// 代码库检索器（跨平台异步文件检索，不阻塞事件循环）
// ====================================================
const CODEBASE_IGNORED_DIRS = new Set([
  'node_modules', '.next', '.git', '_build', 'dist', 'coverage', 'target', '.turbo',
])
const CODEBASE_TEXT_EXTS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mbt', '.json', '.md', '.css', '.prisma', '.sql', '.yml', '.yaml',
])

export class CodebaseRetriever implements Retriever {
  readonly type = 'codebase' as const
  private workspaceRoot: string

  constructor(root?: string) {
    this.workspaceRoot = root || process.cwd()
  }

  async search(_agentId: string, query: string, limit: number): Promise<RetrievalResult[]> {
    try {
      const { readdir, readFile, stat } = await import('fs/promises')
      const path = await import('path')

      const safeQuery = query.trim()
      if (!safeQuery || limit <= 0) return []

      const terms = safeQuery
        .toLowerCase()
        .split(/\s+/)
        .filter((t) => t.length >= 2)
        .slice(0, 6)
      const primaryTerm = safeQuery.toLowerCase()
      const searchTerms = terms.length > 0 ? terms : [primaryTerm]

      const srcCandidate = path.join(this.workspaceRoot, 'src')
      const srcStat = await stat(srcCandidate).catch(() => null)
      const scanRoot = srcStat?.isDirectory() ? srcCandidate : this.workspaceRoot

      const deadline = Date.now() + 3000
      const MAX_FILES = 400
      const MAX_FILE_BYTES = 512 * 1024
      const MAX_DEPTH = 8

      const filesToScan: string[] = []
      const queue: Array<{ dir: string; depth: number }> = [{ dir: scanRoot, depth: 0 }]

      while (queue.length > 0 && filesToScan.length < MAX_FILES && Date.now() < deadline) {
        const current = queue.shift()!
        const entries = await readdir(current.dir, { withFileTypes: true }).catch(() => [])
        for (const entry of entries) {
          if (Date.now() >= deadline || filesToScan.length >= MAX_FILES) break
          if (entry.isDirectory()) {
            if (!CODEBASE_IGNORED_DIRS.has(entry.name) && current.depth < MAX_DEPTH) {
              queue.push({ dir: path.join(current.dir, entry.name), depth: current.depth + 1 })
            }
          } else if (entry.isFile()) {
            const ext = path.extname(entry.name).toLowerCase()
            if (CODEBASE_TEXT_EXTS.has(ext)) {
              filesToScan.push(path.join(current.dir, entry.name))
            }
          }
        }
      }

      const matches: Array<{ file: string; line: number; snippet: string; score: number }> = []
      const CONCURRENCY = 16
      for (let idx = 0; idx < filesToScan.length && Date.now() < deadline && matches.length < limit * 3; idx += CONCURRENCY) {
        const batch = filesToScan.slice(idx, idx + CONCURRENCY)
        await Promise.all(
          batch.map(async (filePath) => {
            const fileStat = await stat(filePath).catch(() => null)
            if (!fileStat || fileStat.size > MAX_FILE_BYTES) return
            const text = await readFile(filePath, 'utf-8').catch(() => '')
            if (!text) return
            const lower = text.toLowerCase()
            if (!lower.includes(primaryTerm) && !searchTerms.some((t) => lower.includes(t))) return

            const lines = text.split(/\r?\n/)
            const relPath = path.relative(this.workspaceRoot, filePath).replace(/\\/g, '/')
            for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
              const lineLower = lines[lineIdx].toLowerCase()
              let hitScore = 0
              if (lineLower.includes(primaryTerm)) {
                hitScore = 1
              } else {
                let termHits = 0
                for (const t of searchTerms) {
                  if (lineLower.includes(t)) termHits++
                }
                if (termHits > 0) hitScore = 0.5 + 0.4 * (termHits / searchTerms.length)
              }
              if (hitScore > 0) {
                matches.push({
                  file: relPath,
                  line: lineIdx + 1,
                  snippet: lines[lineIdx].trim().slice(0, 500),
                  score: hitScore,
                })
                break
              }
            }
          })
        )
      }

      matches.sort((a, b) => b.score - a.score)
      return matches.slice(0, limit).map((m, i) => ({
        source: 'codebase' as const,
        content: `${m.file}:${m.line}\n  ${m.snippet}`,
        relevance: Math.max(0.1, Math.min(1, m.score - i * 0.05)),
        citation: `#code:${m.file}:${m.line}`,
        metadata: { file: m.file, line: m.line, rank: i + 1 },
      }))
    } catch {
      return []
    }
  }
}

// ====================================================
// 注册表：按名称获取检索器
// ====================================================
const globalForRetrievers = globalThis as unknown as {
  __tagentRetrievers?: Map<string, Retriever>
}
const retrievers = globalForRetrievers.__tagentRetrievers ?? new Map<string, Retriever>()
if (process.env.NODE_ENV !== 'production') {
  globalForRetrievers.__tagentRetrievers = retrievers
}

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
