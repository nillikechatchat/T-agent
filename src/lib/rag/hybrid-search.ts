// ====================================================
// Hybrid Search：轻量混合检索评分（BM25 风格 + 重要性 + 时效）
// 不依赖外部向量服务，直接在内存中对候选集合做确定性排序，
// 用于记忆 / 知识库检索的质量增强。
// ====================================================

export interface HybridSearchCandidate {
  id: string
  content: string
  title?: string
  tags?: string
  importance?: number
  updatedAt?: Date | string
}

export interface HybridSearchOptions {
  limit?: number
  recencyHalfLifeDays?: number
  importanceWeight?: number
}

const K1 = 1.2
const B = 0.75

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\w一-鿿]+/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= 2)
}

/** 单遍 BM25 打分，O(n)，不依赖数据库 FTS */
export function hybridRank<T extends HybridSearchCandidate>(
  candidates: T[],
  query: string,
  options: HybridSearchOptions = {}
): Array<T & { score: number }> {
  const queryTerms = tokenize(query)
  if (candidates.length === 0) return []

  const limit = Math.max(1, options.limit ?? 10)
  const halfLifeMs = (options.recencyHalfLifeDays ?? 30) * 86_400_000
  const importanceWeight = options.importanceWeight ?? 0.25

  const termFreqs = new Array<Map<string, number>>(candidates.length)
  const docLens = new Array<number>(candidates.length)
  let totalLen = 0
  const df = new Map<string, number>()

  for (let index = 0; index < candidates.length; index++) {
    const candidate = candidates[index]
    const text = `${candidate.title || ''} ${candidate.tags || ''} ${candidate.content || ''}`
    const tokens = tokenize(text)
    const freq = new Map<string, number>()
    for (const token of tokens) {
      freq.set(token, (freq.get(token) || 0) + 1)
    }
    termFreqs[index] = freq
    docLens[index] = tokens.length || 1
    totalLen += docLens[index]
    for (const term of new Set(tokens)) {
      df.set(term, (df.get(term) || 0) + 1)
    }
  }

  const avgLen = totalLen / candidates.length || 1
  const docCount = candidates.length
  const now = Date.now()

  const scored = candidates.map((candidate, index) => {
    const freq = termFreqs[index]
    let bm25 = 0
    for (const term of queryTerms) {
      const f = freq.get(term) || 0
      if (f === 0) continue
      const docFreq = df.get(term) || 1
      const idf = Math.log(1 + (docCount - docFreq + 0.5) / (docFreq + 0.5))
      bm25 += idf * ((f * (K1 + 1)) / (f + K1 * (1 - B + (B * docLens[index]) / avgLen)))
    }

    const updatedAt = candidate.updatedAt ? new Date(candidate.updatedAt).getTime() : now
    const ageMs = Math.max(0, now - updatedAt)
    const recency = Math.pow(0.5, ageMs / halfLifeMs)
    const importance = candidate.importance ?? 0.5

    const score = bm25 * (1 + importanceWeight * importance) * (0.6 + 0.4 * recency)
    return { ...candidate, score }
  })

  return scored.sort((left, right) => right.score - left.score).slice(0, limit)
}
