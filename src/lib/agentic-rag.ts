// ====================================================
// Agentic RAG Engine — 智能体驱动的检索增强生成
// 自主规划检索策略 → 多源并行检索 → 置信度评估 → 多轮改写
// ====================================================

import { getEnabledRetrievers } from './rag/retrievers'
import type { RetrievalResult, Retriever } from './rag/retrievers'
import { normalizeMemoryEvidence, type MemoryEvidence } from '@/lib/memory-learning'

interface ComplexityResult {
  requiresMultiHop: boolean
  requiresCrossValidation: boolean
  requiresExternalSearch: boolean
  estimatedSources: number
  queryKeywords: string[]
}

interface RetrievalPlan {
  sources: Array<{
    type: RetrievalResult['source']
    query: string
    limit: number
    weight: number
  }>
  strategy: 'parallel' | 'sequential' | 'cascade'
  maxRounds: number
  confidenceThreshold: number
}

interface BuildContextOptions {
  agentId: string
  query: string
  sources?: string[]
  enableWebSearch?: boolean
  enableCodeSearch?: boolean
  enableCrossValidation?: boolean
  maxRounds?: number
  confidenceThreshold?: number
}

export interface BuildFullContextResult {
  context: string
  memoryEvidence: MemoryEvidence[]
}

// ====================================================
// 复杂度分析器
// ====================================================
function analyzeComplexity(query: string): ComplexityResult {
  const lower = query.toLowerCase()

  const multiHopKeywords = ['为什么', 'how', 'why', '分析', '对比', '相比', '区别', 'vs']
  const crossValidationKeywords = ['确认', '验证', '是否', '正确', '对错', 'true', 'false', 'verify']
  const externalKeywords = ['最新', '最新版', '文档', '官方', 'doc', 'api', '版本', 'release']

  const requiresMultiHop = multiHopKeywords.some(k => lower.includes(k))
  const requiresCrossValidation = crossValidationKeywords.some(k => lower.includes(k))
  const requiresExternalSearch = externalKeywords.some(k => lower.includes(k))

  const words = query.split(/\s+/).filter(w => w.length >= 2)
  const stopWords = new Set(['的', '了', '是', '在', '我', '你', '他', '她', '它', '们', '吗', '呢', '啊', '吧', '吗', '这', '那'])
  const queryKeywords = words.filter(w => !stopWords.has(w.toLowerCase()))

  const estimatedSources = requiresMultiHop ? 3 : (requiresExternalSearch ? 3 : 2)

  return { requiresMultiHop, requiresCrossValidation, requiresExternalSearch, estimatedSources, queryKeywords }
}

// ====================================================
// 检索计划器
// ====================================================
function planRetrieval(query: string, complexity: ComplexityResult, options: BuildContextOptions): RetrievalPlan {
  const sources: RetrievalPlan['sources'] = []
  const defaultTypes: RetrievalResult['source'][] = options.sources?.length
    ? (options.sources as RetrievalResult['source'][])
    : ['knowledge_base', 'memory']

  for (const type of defaultTypes) {
    if (type === 'web_search' && !options.enableWebSearch) continue
    if (type === 'codebase' && !options.enableCodeSearch) continue

    sources.push({
      type,
      query,
      limit: type === 'web_search' ? 5 : 10,
      weight: type === 'knowledge_base' ? 1.0 : (type === 'memory' ? 0.9 : (type === 'codebase' ? 0.7 : 0.6)),
    })
  }

  if (options.enableWebSearch && !defaultTypes.includes('web_search')) {
    sources.push({ type: 'web_search', query, limit: 5, weight: 0.6 })
  }

  if (options.enableCodeSearch && !defaultTypes.includes('codebase')) {
    sources.push({ type: 'codebase', query, limit: 5, weight: 0.7 })
  }

  const strategy = complexity.requiresMultiHop ? 'cascade' : 'parallel'

  return {
    sources,
    strategy,
    maxRounds: options.maxRounds || 3,
    confidenceThreshold: options.confidenceThreshold || 0.7,
  }
}

// ====================================================
// 多源检索执行器
// ====================================================
async function executeRetrieval(
  plan: RetrievalPlan,
  agentId: string,
): Promise<RetrievalResult[]> {
  const retrievers = getEnabledRetrievers(plan.sources.map(s => s.type))

  if (plan.strategy === 'parallel') {
    const resultsPerSource = await Promise.all(
      plan.sources.map(async (src) => {
        const retriever = retrievers.find(r => r.type === src.type)
        if (!retriever) return []
        const results = await retriever.search(agentId, src.query, src.limit)
        return results.map(r => ({ ...r, relevance: r.relevance * src.weight }))
      })
    )
    return deduplicateResults(resultsPerSource.flat())
  }

  if (plan.strategy === 'cascade') {
    const allResults: RetrievalResult[] = []
    for (const src of plan.sources) {
      const retriever = retrievers.find(r => r.type === src.type)
      if (!retriever) continue
      const results = await retriever.search(agentId, src.query, src.limit)
      allResults.push(...results.map(r => ({ ...r, relevance: r.relevance * src.weight })))
    }
    return deduplicateResults(allResults)
  }

  return []
}

// ====================================================
// 置信度评估器
// ====================================================
async function evaluateConfidence(
  results: RetrievalResult[],
  query: string,
  threshold: number,
): Promise<{ score: number; gaps: string[]; satisfied: boolean; suggestedRewrites: string[] }> {
  if (results.length === 0) {
    return { score: 0, gaps: ['未找到任何相关内容'], satisfied: false, suggestedRewrites: [query.split(' ').slice(0, 3).join(' ')] }
  }

  const avgRelevance = results.reduce((sum, r) => sum + r.relevance, 0) / results.length
  const coverageBonus = Math.min(results.length / 5, 1) * 0.3
  const crossSourceBonus = new Set(results.map(r => r.source)).size >= 2 ? 0.1 : 0
  const hasHighRelevance = results.some(r => r.relevance >= 0.8) ? 0.1 : 0

  const score = Math.min(avgRelevance + coverageBonus + crossSourceBonus + hasHighRelevance, 1)
  const satisfied = score >= threshold

  const gaps: string[] = []
  if (avgRelevance < 0.4) gaps.push('检索结果相关度较低')
  if (results.length < 3) gaps.push('检索结果数量不足')
  if (new Set(results.map(r => r.source)).size < 2) gaps.push('缺少多来源交叉验证')

  const suggestedRewrites: string[] = []
  if (!satisfied) {
    const keywords = query.split(/\s+/).filter((w: string) => w.length >= 3).slice(0, 4)
    if (keywords.length > 0) {
      suggestedRewrites.push(keywords.join(' '))
      if (keywords.length >= 3) suggestedRewrites.push(keywords.slice(1).join(' '))
    }
  }

  return { score, gaps, satisfied, suggestedRewrites }
}

// ====================================================
// 上下文构建器
// ====================================================
function buildContext(results: RetrievalResult[], _agentId: string): string {
  if (results.length === 0) return ''

  const sorted = [...results].sort((a, b) => b.relevance - a.relevance)

  const parts: string[] = ['## 检索上下文（Agentic RAG）\n']

  let kbCount = 0
  let memCount = 0
  let webCount = 0
  let codeCount = 0

  for (const r of sorted) {
    const sourceLabel = r.source === 'knowledge_base' ? `知识库条目 #${++kbCount}`
      : r.source === 'memory' ? `记忆 #${++memCount}`
      : r.source === 'web_search' ? `网页搜索 #${++webCount}`
      : `代码检索 #${++codeCount}`

    parts.push(`### ${sourceLabel}（相关度: ${(r.relevance * 100).toFixed(0)}%）`)
    parts.push(r.content)
    parts.push(`_引用: ${r.citation}_`)
    parts.push('')
  }

  return parts.join('\n')
}

// ====================================================
// 去重与置信度排序
// ====================================================
function deduplicateResults(results: RetrievalResult[]): RetrievalResult[] {
  const seen = new Set<string>()
  return results.filter(r => {
    const key = r.content.slice(0, 100)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  }).sort((a, b) => b.relevance - a.relevance)
}

// ====================================================
// 公开 API
// ====================================================
export class AgenticRAGEngine {
  async analyzeComplexity(query: string): Promise<ComplexityResult> {
    return analyzeComplexity(query)
  }

  async planRetrieval(query: string, complexity: ComplexityResult, options: BuildContextOptions): Promise<RetrievalPlan> {
    return planRetrieval(query, complexity, options)
  }

  async executeRetrieval(plan: RetrievalPlan, agentId: string): Promise<RetrievalResult[]> {
    return executeRetrieval(plan, agentId)
  }

  async evaluateConfidence(results: RetrievalResult[], query: string, threshold?: number): Promise<{
    score: number
    gaps: string[]
    satisfied: boolean
    suggestedRewrites: string[]
  }> {
    return evaluateConfidence(results, query, threshold || 0.7)
  }

  async buildContext(results: RetrievalResult[], agentId: string): Promise<string> {
    return buildContext(results, agentId)
  }

  async buildFullContext(options: BuildContextOptions): Promise<string> {
    return (await this.buildFullContextWithDetails(options)).context
  }

  async buildFullContextWithDetails(options: BuildContextOptions): Promise<BuildFullContextResult> {
    const complexity = await this.analyzeComplexity(options.query)
    const plan = await this.planRetrieval(options.query, complexity, options)

    let allResults = await this.executeRetrieval(plan, options.agentId)

    let satisfied = false
    let rounds = 1

    while (!satisfied && rounds < plan.maxRounds) {
      const confidence = await this.evaluateConfidence(allResults, options.query, plan.confidenceThreshold)
      if (confidence.satisfied) {
        satisfied = true
        break
      }
      if (plan.sources.length === 0) break

      // 使用 suggestedRewrites 改写查询词重新检索
      for (const rewrite of confidence.suggestedRewrites.slice(0, 1)) {
        try {
          const rewrittenPlan: RetrievalPlan = {
            ...plan,
            sources: plan.sources.map((s) => ({ ...s, query: rewrite })),
            strategy: 'parallel',
          }
          const newResults = await this.executeRetrieval(rewrittenPlan, options.agentId)
          for (const r of newResults) {
            if (!allResults.some((existing) => existing.citation === r.citation)) {
              allResults.push(r)
            }
          }
        } catch {
          // 单次改写检索失败不阻塞整体流程
        }
      }
      rounds++
    }

    const context = await this.buildContext(allResults, options.agentId)
    const sortedResults = [...allResults].sort((left, right) => right.relevance - left.relevance)
    const memoryEvidence = normalizeMemoryEvidence(
      sortedResults
        .filter((result) => result.source === 'memory')
        .map((result) => ({
          memoryId: typeof result.metadata.id === 'string' ? result.metadata.id : '',
          source: 'rag',
          score: Math.max(result.relevance, 0.01),
        }))
    )
    return { context, memoryEvidence }
  }
}

const globalForRag = globalThis as unknown as {
  __tagentAgenticRagEngine?: AgenticRAGEngine
}

export function getAgenticRAGEngine(): AgenticRAGEngine {
  if (!globalForRag.__tagentAgenticRagEngine) {
    globalForRag.__tagentAgenticRagEngine = new AgenticRAGEngine()
  }
  return globalForRag.__tagentAgenticRagEngine
}
