import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  compactSessionHistory,
  extractPinnedFacts,
  shouldCompact,
  type CompactableMessage,
} from '@/lib/execution/session-compaction'
import { hybridRank, resetHybridSearchIndexCacheForTests } from '@/lib/rag/hybrid-search'
import { KnowledgeBaseRetriever } from '@/lib/rag/retrievers'
import { searchKnowledge } from '@/lib/knowledge'
import {
  evaluateAssertions,
  parseAssertions,
  runEvaluationReplay,
  type ReplayAssertion,
} from '@/lib/evolution/replay-runner'
import {
  buildMemoryBlockContext,
  deleteMemoryBlock,
  getMemoryBlocks,
  upsertMemoryBlock,
  MAX_BLOCK_CHARS,
} from '@/lib/memory-blocks'
import { searchAvailableTools } from '@/lib/tools'

const mocks = vi.hoisted(() => ({
  memoryBlockFindMany: vi.fn(),
  memoryBlockFindUnique: vi.fn(),
  memoryBlockUpsert: vi.fn(),
  memoryBlockDeleteMany: vi.fn(),
  memoryBlockRevisionCreate: vi.fn(),
  memoryBlockRevisionFindMany: vi.fn(),
  evaluationCaseFindMany: vi.fn(),
  knowledgeBaseFindMany: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    memoryBlock: {
      findMany: mocks.memoryBlockFindMany,
      findUnique: mocks.memoryBlockFindUnique,
      upsert: mocks.memoryBlockUpsert,
      deleteMany: mocks.memoryBlockDeleteMany,
    },
    memoryBlockRevision: {
      create: mocks.memoryBlockRevisionCreate,
      findMany: mocks.memoryBlockRevisionFindMany,
    },
    evaluationCase: {
      findMany: mocks.evaluationCaseFindMany,
    },
    knowledgeBase: {
      findMany: mocks.knowledgeBaseFindMany,
    },
  },
}))

vi.mock('@/lib/mcp-v2/tool-adapter', () => ({
  loadMcpToolsForAgent: vi.fn().mockResolvedValue({ tools: [] }),
}))

// ----------------------------------------------------
// Session Compaction
// ----------------------------------------------------
function makeMessages(count: number, contentLen = 40): CompactableMessage[] {
  const messages: CompactableMessage[] = [{ role: 'system', content: '系统提示词' }]
  for (let index = 0; index < count; index++) {
    messages.push({
      role: index % 2 === 0 ? 'user' : 'assistant',
      content: `消息 ${index} ` + '内容'.repeat(contentLen),
    })
  }
  return messages
}

describe('session-compaction', () => {
  it('does not compact when under budget trigger', () => {
    const messages = makeMessages(4, 5)
    const result = compactSessionHistory(messages, { budgetChars: 100_000 })
    expect(result.compacted).toBe(false)
    expect(result.droppedMessages).toBe(0)
    expect(result.messages).toHaveLength(messages.length)
  })

  it('compacts long history keeping system, first user and recent messages', () => {
    const messages = makeMessages(20, 200)
    const result = compactSessionHistory(messages, {
      budgetChars: 200,
      triggerRatio: 0.5,
      keepRecent: 4,
    })
    expect(result.compacted).toBe(true)
    expect(result.droppedMessages).toBeGreaterThan(0)
    expect(result.messages[0].role).toBe('system')
    // 首条 user 消息（原始诉求）被保留
    expect(result.messages[1].role).toBe('user')
    expect(result.messages[1].content).toContain('消息 0')
    // 摘要消息插入在中间
    expect(result.messages.some((m) => m.compacted)).toBe(true)
    // 最近 4 条保留
    expect(result.messages.slice(-4)).toEqual(messages.slice(-4))
    expect(result.compactedChars).toBeLessThan(result.originalChars)
  })

  it('extracts pinned facts: file paths and decisions', () => {
    const messages: CompactableMessage[] = [
      { role: 'system', content: 'ignored' },
      { role: 'user', content: '请修改 src/lib/hermes.ts 的流式逻辑' },
      { role: 'assistant', content: '我们决定使用 Promise.all 并行执行，必须保持顺序' },
    ]
    const facts = extractPinnedFacts(messages)
    expect(facts.some((fact) => fact.includes('src/lib/hermes.ts'))).toBe(true)
    expect(facts.some((fact) => fact.startsWith('决策:'))).toBe(true)
  })

  it('shouldCompact respects ratio', () => {
    const messages = makeMessages(2, 30)
    expect(shouldCompact(messages, { budgetChars: 100_000 })).toBe(false)
    expect(shouldCompact(messages, { budgetChars: 100, triggerRatio: 0.5 })).toBe(true)
  })
})

// ----------------------------------------------------
// Hybrid Search
// ----------------------------------------------------
describe('hybridRank', () => {
  it('returns empty for empty candidates', () => {
    expect(hybridRank([], '查询')).toEqual([])
  })

  it('ranks relevant documents higher and respects limit', () => {
    const candidates = [
      { id: '1', content: 'moonbit workflow engine wavefront planner', importance: 0.9 },
      { id: '2', content: 'unrelated cooking recipe about tomatoes', importance: 0.1 },
      { id: '3', content: 'workflow checkpoint resume durable execution', importance: 0.8 },
    ]
    const ranked = hybridRank(candidates, 'workflow engine')
    expect(ranked.length).toBe(3)
    expect(ranked[0].score).toBeGreaterThan(ranked[2].score)
    expect(ranked[0].id === '1' || ranked[0].id === '3').toBe(true)

    const limited = hybridRank(candidates, 'workflow', { limit: 1 })
    expect(limited).toHaveLength(1)
  })

  it('zero-match queries score zero but still return sorted', () => {
    const candidates = [{ id: 'a', content: 'nothing here' }]
    const ranked = hybridRank(candidates, 'zzz_nomatch_term')
    expect(ranked[0].score).toBe(0)
  })

  it('supports Chinese bigram matching and reuses the document index', () => {
    resetHybridSearchIndexCacheForTests()
    const candidates = [
      { id: 'cn-1', content: '智能体记忆检索采用混合排序与时间衰减' },
      { id: 'cn-2', content: '今天适合学习烹饪和旅行计划' },
    ]
    const first = hybridRank(candidates, '记忆检索', { limit: 2 })
    const second = hybridRank(candidates, '混合排序', { limit: 2 })
    expect(first[0].id).toBe('cn-1')
    expect(first[0].score).toBeGreaterThan(0)
    expect(second[0].id).toBe('cn-1')
    expect(second[0].score).toBeGreaterThan(0)
  })

  it('rebuilds changed documents without reusing stale term frequencies', () => {
    const candidates = [{ id: 'doc-1', content: 'workflow checkpoint' }]
    expect(hybridRank(candidates, 'workflow')[0].score).toBeGreaterThan(0)
    candidates[0].content = 'cooking recipe'
    expect(hybridRank(candidates, 'workflow')[0].score).toBe(0)
    expect(hybridRank(candidates, 'cooking')[0].score).toBeGreaterThan(0)
  })

  it('expands Chinese phrases while retaining agent visibility filters', async () => {
    mocks.knowledgeBaseFindMany.mockResolvedValue([])
    await searchKnowledge('智能体记忆检索', 5, 'agent-1')

    const args = mocks.knowledgeBaseFindMany.mock.calls.at(-1)?.[0]
    expect(args.take).toBe(20)
    expect(args.where.status).toBe('active')
    expect(args.where.AND[0]).toEqual({ OR: [{ agentId: 'agent-1' }, { agentId: null }] })
    expect(JSON.stringify(args.where.AND[1])).toContain('记忆')
    expect(JSON.stringify(args.where.AND[1])).toContain('检索')
  })

  it('KnowledgeBaseRetriever uses hybridRank to order results', async () => {
    mocks.knowledgeBaseFindMany.mockResolvedValue([
      {
        id: 'kb1',
        title: '其他条目',
        tags: '',
        content: '随便提了一句 workflow',
        category: 'general',
        wordCount: 10,
        createdAt: new Date(),
        updatedAt: new Date(Date.now() - 60 * 86_400_000),
      },
      {
        id: 'kb2',
        title: 'Workflow Engine 架构',
        tags: 'workflow,engine',
        content: 'workflow engine durable checkpoint and resume',
        category: 'general',
        wordCount: 20,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ])
    const retriever = new KnowledgeBaseRetriever()
    const results = await retriever.search('agent-1', 'workflow engine', 5)
    expect(results).toHaveLength(2)
    expect(results[0].citation).toBe('#kb:kb2')
    expect(results[0].metadata.hybridScore).toBeGreaterThan(0)
  })
})

// ----------------------------------------------------
// Replay Runner
// ----------------------------------------------------
describe('replay-runner', () => {
  it('parses assertions safely', () => {
    expect(parseAssertions('not json')).toEqual([])
    expect(parseAssertions('{"a":1}')).toEqual([])
    const assertions = parseAssertions('[{"type":"contains","value":"hello"},{"type":"max_tokens","value":100}]')
    expect(assertions).toHaveLength(2)
    expect(assertions[0].type).toBe('contains')
  })

  it('evaluates assertions with weighted scoring', () => {
    const assertions: ReplayAssertion[] = [
      { type: 'contains', value: 'hello' },
      { type: 'not_contains', value: 'error' },
      { type: 'regex', value: '^hel' },
      { type: 'max_tokens', value: 100 },
      { type: 'max_latency_ms', value: 1000 },
    ]
    const pass = evaluateAssertions('hello world', { tokensUsed: 50, latencyMs: 200 }, assertions)
    expect(pass.passed).toBe(true)
    expect(pass.score).toBe(1)

    // 'hello error'：contains/regex 通过，not_contains/max_tokens/max_latency 失败
    const fail = evaluateAssertions('hello error', { tokensUsed: 150, latencyMs: 2000 }, assertions)
    expect(fail.passed).toBe(false)
    expect(fail.failures.length).toBe(3)
    expect(fail.score).toBeCloseTo(0.4, 5)
  })

  it('runs replay over evaluation cases with executor', async () => {
    mocks.evaluationCaseFindMany.mockResolvedValue([
      {
        id: 'c1',
        agentId: 'agent-1',
        category: 'general',
        input: 'say hello',
        assertions: JSON.stringify([{ type: 'contains', value: 'hello' }]),
      },
      {
        id: 'c2',
        agentId: 'agent-1',
        category: 'general',
        input: 'boom',
        assertions: JSON.stringify([{ type: 'contains', value: 'hello' }]),
      },
    ])

    const report = await runEvaluationReplay({
      agentId: 'agent-1',
      executor: async (input) => {
        if (input === 'boom') throw new Error('executor failure')
        return { output: 'hello there', tokensUsed: 10, latencyMs: 5 }
      },
    })

    expect(report.totalCases).toBe(2)
    expect(report.passedCases).toBe(1)
    expect(report.passRate).toBeCloseTo(0.5, 5)
    expect(report.results[1].failures[0]).toContain('executor_error')
    expect(mocks.evaluationCaseFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { agentId: 'agent-1' } })
    )
  })
})

// ----------------------------------------------------
// Memory Blocks
// ----------------------------------------------------
describe('memory-blocks', () => {
  beforeEach(() => vi.clearAllMocks())

  it('upserts memory block with truncation and label trimming', async () => {
    mocks.memoryBlockUpsert.mockResolvedValue({ id: 'mb1' })
    await upsertMemoryBlock({
      agentId: 'agent-1',
      label: '  persona  ',
      content: 'x'.repeat(MAX_BLOCK_CHARS + 500),
      pinned: false,
      updatedBy: 'tester',
    })
    expect(mocks.memoryBlockUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { agentId_label: { agentId: 'agent-1', label: 'persona' } },
        create: expect.objectContaining({
          label: 'persona',
          content: 'x'.repeat(MAX_BLOCK_CHARS),
          pinned: false,
        }),
        update: expect.objectContaining({ version: { increment: 1 } }),
      })
    )
  })

  it('rejects empty label', async () => {
    await expect(
      upsertMemoryBlock({ agentId: 'agent-1', label: '   ', content: 'x' })
    ).rejects.toThrow('label 不能为空')
  })

  it('builds pinned-only context string', async () => {
    mocks.memoryBlockFindMany.mockResolvedValue([
      { id: '1', agentId: 'agent-1', label: 'persona', content: '冷静严谨', pinned: true, version: 3, updatedBy: '' },
    ])
    const context = await buildMemoryBlockContext('agent-1')
    expect(context).toContain('常驻核心记忆')
    expect(context).toContain('[persona] v3')
    expect(context).toContain('冷静严谨')
    expect(mocks.memoryBlockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { agentId: 'agent-1', pinned: true } })
    )
  })

  it('returns empty context when no pinned blocks', async () => {
    mocks.memoryBlockFindMany.mockResolvedValue([])
    expect(await buildMemoryBlockContext('agent-1')).toBe('')
    expect(await getMemoryBlocks('')).toEqual([])
  })

  it('deletes blocks by label', async () => {
    mocks.memoryBlockDeleteMany.mockResolvedValue({ count: 1 })
    expect(await deleteMemoryBlock('agent-1', 'persona')).toBe(true)
    mocks.memoryBlockDeleteMany.mockResolvedValue({ count: 0 })
    expect(await deleteMemoryBlock('agent-1', 'missing')).toBe(false)
  })
})

// ----------------------------------------------------
// Deferred Tool Search
// ----------------------------------------------------
describe('searchAvailableTools', () => {
  it('matches builtin tools by keyword with scoring', async () => {
    const results = await searchAvailableTools('agent-1', 'file')
    expect(results.length).toBeGreaterThan(0)
    expect(results.some((tool) => tool.name === 'read_file')).toBe(true)
    expect(results.every((tool) => tool.score > 0)).toBe(true)
    expect(results.every((tool) => tool.source === 'builtin')).toBe(true)
    for (let index = 1; index < results.length; index++) {
      expect(results[index - 1].score).toBeGreaterThanOrEqual(results[index].score)
    }
  })

  it('returns empty for unmatched query', async () => {
    const results = await searchAvailableTools('agent-1', 'zzz_nomatch')
    expect(results).toEqual([])
  })

  it('respects limit cap', async () => {
    const results = await searchAvailableTools('agent-1', 'file memory search tool', 3)
    expect(results.length).toBeLessThanOrEqual(3)
  })
})
