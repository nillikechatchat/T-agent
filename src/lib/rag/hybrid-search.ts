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
  rankingImportance?: number
  updatedAt?: Date | string
}

export interface HybridSearchOptions {
  limit?: number
  recencyHalfLifeDays?: number
  importanceWeight?: number
}

interface IndexedDocument {
  tokens: string[]
  frequencies: Map<string, number>
  length: number
  fingerprint: string
}

export function resetHybridSearchIndexCacheForTests(): void {
  indexCache.clear()
}

interface CachedIndex {
  documents: IndexedDocument[]
  averageLength: number
  documentFrequency: Map<string, number>
}

const K1 = 1.2
const B = 0.75
const INDEX_CACHE_LIMIT = 100
const INDEX_CACHE_MAX_CANDIDATES = 200
const INDEX_CACHE_TTL_MS = 60_000
const globalForSearch = globalThis as unknown as {
  __tagentHybridSearchCache?: Map<string, { expiresAt: number; index: CachedIndex }>
}
const indexCache = globalForSearch.__tagentHybridSearchCache ?? new Map<string, { expiresAt: number; index: CachedIndex }>()
globalForSearch.__tagentHybridSearchCache = indexCache

function tokenize(text: string): string[] {
  const normalized = text
    .toLowerCase()
    .replace(/[^\w一-鿿]+/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= 2)
  const tokens: string[] = []
  for (const token of normalized) {
    if (/[一-鿿]/.test(token)) {
      if (token.length === 2) tokens.push(token)
      for (let index = 0; index < token.length - 1; index++) {
        tokens.push(token.slice(index, index + 2))
      }
      if (token.length > 4) {
        for (let index = 0; index < token.length - 3; index += 2) {
          tokens.push(token.slice(index, index + 4))
        }
      }
    } else {
      tokens.push(token)
    }
  }
  return tokens
}

function buildIndex<T extends HybridSearchCandidate>(candidates: T[]): CachedIndex {
  const documents = candidates.map((candidate) => {
    return indexDocument(candidate)
  })
  return finalizeIndex(documents)
}

function documentText(candidate: HybridSearchCandidate): string {
  return `${candidate.title || ''} ${candidate.tags || ''} ${candidate.content || ''}`
}

function fingerprint(text: string): string {
  let hash = 2166136261
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return `${text.length}:${(hash >>> 0).toString(36)}`
}

function indexDocument(candidate: HybridSearchCandidate, previous?: IndexedDocument): IndexedDocument {
  const text = documentText(candidate)
  const contentFingerprint = fingerprint(text)
  if (previous?.fingerprint === contentFingerprint) return previous

  const tokens = tokenize(text)
  const frequencies = new Map<string, number>()
  for (const token of tokens) frequencies.set(token, (frequencies.get(token) || 0) + 1)
  return {
    tokens,
    frequencies,
    length: tokens.length || 1,
    fingerprint: contentFingerprint,
  }
}

function finalizeIndex(documents: IndexedDocument[]): CachedIndex {
  const documentFrequency = new Map<string, number>()
  let totalLength = 0
  for (const document of documents) {
    totalLength += document.length
    for (const term of new Set(document.tokens)) {
      documentFrequency.set(term, (documentFrequency.get(term) || 0) + 1)
    }
  }
  return {
    documents,
    averageLength: totalLength / Math.max(1, documents.length),
    documentFrequency,
  }
}

function getIndex<T extends HybridSearchCandidate>(candidates: T[]): CachedIndex {
  if (candidates.length > INDEX_CACHE_MAX_CANDIDATES) return buildIndex(candidates)

  const cacheKey = candidates
    .map((candidate) => `${candidate.id.length}:${candidate.id}`)
    .join('')
  const cached = indexCache.get(cacheKey)
  const now = Date.now()
  const reusable = cached && cached.expiresAt > now ? cached : undefined
  const canReuse = Boolean(reusable)
  const previousDocuments = reusable?.index.documents ?? []
  const documents = candidates.map((candidate, index) =>
    indexDocument(candidate, previousDocuments[index])
  )
  const index = canReuse && documents.every((document, index) => document === previousDocuments[index])
    ? reusable!.index
    : finalizeIndex(documents)

  indexCache.set(cacheKey, { expiresAt: now + INDEX_CACHE_TTL_MS, index })
  while (indexCache.size > INDEX_CACHE_LIMIT) {
    const oldestKey = indexCache.keys().next().value
    if (!oldestKey) break
    indexCache.delete(oldestKey)
  }
  return index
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

  const searchIndex = getIndex(candidates)
  const docCount = candidates.length
  const now = Date.now()

  const scored = candidates.map((candidate, index) => {
    const document = searchIndex.documents[index]
    const freq = document.frequencies
    let bm25 = 0
    for (const term of queryTerms) {
      const f = freq.get(term) || 0
      if (f === 0) continue
      const docFreq = searchIndex.documentFrequency.get(term) || 1
      const idf = Math.log(1 + (docCount - docFreq + 0.5) / (docFreq + 0.5))
      bm25 += idf * ((f * (K1 + 1)) / (f + K1 * (1 - B + (B * document.length) / searchIndex.averageLength)))
    }

    const updatedAt = candidate.updatedAt ? new Date(candidate.updatedAt).getTime() : now
    const ageMs = Math.max(0, now - updatedAt)
    const recency = Math.pow(0.5, ageMs / halfLifeMs)
    const importance = candidate.rankingImportance ?? candidate.importance ?? 0.5

    const score = bm25 * (1 + importanceWeight * importance) * (0.6 + 0.4 * recency)
    return { ...candidate, score }
  })

  return scored.sort((left, right) => right.score - left.score).slice(0, limit)
}
