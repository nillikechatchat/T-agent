import { chatCompletion, resolveModel } from '@/lib/llm'
import { getMemoryBlocks, MAX_BLOCK_CHARS } from '@/lib/memory-blocks'

export type MemoryCurationAction = 'merge' | 'trim' | 'delete'

export interface MemoryCurationSuggestion {
  id: string
  action: MemoryCurationAction
  labels: string[]
  content: string
  reason: string
}

export interface MemoryCurationResult {
  suggestions: MemoryCurationSuggestion[]
  reason: string
}

function normalizeLabel(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, 64) : ''
}

function parseCuration(
  content: string,
  knownLabels: Set<string>
): MemoryCurationSuggestion[] {
  try {
    const cleaned = content.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '')
    const parsed = JSON.parse(cleaned) as unknown
    const candidate = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { suggestions?: unknown }).suggestions)
        ? (parsed as { suggestions: unknown[] }).suggestions
        : []
    return candidate.map((item) => {
      if (!item || typeof item !== 'object') return null
      const record = item as Record<string, unknown>
      const action = record.action === 'merge' || record.action === 'trim' || record.action === 'delete'
        ? record.action
        : 'trim'
      const rawLabels = Array.isArray(record.labels) ? record.labels : [record.label]
      const labels = [...new Set(rawLabels
        .map(normalizeLabel)
        .filter((label) => label && knownLabels.has(label)))]
      if (labels.length === 0) return null
      const suggestionContent = typeof record.content === 'string'
        ? record.content.trim().slice(0, MAX_BLOCK_CHARS)
        : ''
      if (action !== 'delete' && !suggestionContent) return null
      return {
        id: `${action}:${labels.join('|')}`,
        action,
        labels,
        content: suggestionContent,
        reason: typeof record.reason === 'string' ? record.reason.slice(0, 300) : '',
      }
    }).filter((item): item is MemoryCurationSuggestion => Boolean(item)).slice(0, 8)
  } catch {
    return []
  }
}

/**
 * 基于当前常驻记忆块生成整理建议：合并重复块、压缩超长块、清理过时块。
 * 只返回候选，不自动写入记忆，也不调用外部工具。
 */
export async function suggestMemoryCuration(agentId: string): Promise<MemoryCurationResult> {
  const blocks = await getMemoryBlocks(agentId)
  if (blocks.length === 0) {
    return { suggestions: [], reason: '当前没有常驻记忆块可整理' }
  }

  const knownLabels = new Set(blocks.map((block) => block.label))
  const longBlocks = blocks.filter((block) => block.content.length > 1200)
  const emptyBlocks = blocks.filter((block) => !block.content.trim())

  try {
    const model = await resolveModel()
    const result = await chatCompletion([
      {
        role: 'system',
        content: [
          '你是 Personal Agent 的长期记忆整理器。只输出 JSON：{"suggestions":[{"action":"merge|trim|delete","labels":["..."],"content":"...","reason":"..."}]}。',
          '规则：',
          '1. 只能使用给定记忆块 label，不能新建块。',
          '2. merge 把内容重叠的多个块合并为一个新块，content 为合并后的完整内容。',
          '3. trim 压缩超长或冗余的块，content 为压缩后的内容。',
          '4. delete 删除明确过时、已被覆盖或空白的块，content 留空。',
          '5. 每条内容不超过 2000 字；不要编造用户未提供的事实；不要包含密码、密钥、联系方式等敏感信息。',
          '6. 最多 8 条建议；没有需要整理时返回空数组。',
        ].join('\n'),
      },
      {
        role: 'user',
        content: JSON.stringify({
          blocks: blocks.map((block) => ({
            label: block.label,
            content: block.content.slice(0, 2000),
            version: block.version,
          })),
          hints: {
            longBlocks: longBlocks.map((block) => block.label),
            emptyBlocks: emptyBlocks.map((block) => block.label),
          },
        }),
      },
    ], { model, temperature: 0.2, agentId, taskType: 'analysis' })
    const suggestions = parseCuration(result.content || '', knownLabels)
    return {
      suggestions,
      reason: suggestions.length > 0 ? '基于当前常驻记忆块整理' : '记忆块已经比较整洁',
    }
  } catch {
    const fallback: MemoryCurationSuggestion[] = [
      ...longBlocks.map((block) => ({
        id: `trim:${block.label}`,
        action: 'trim' as const,
        labels: [block.label],
        content: block.content.slice(0, 1200),
        reason: '记忆块超过 1200 字，建议压缩',
      })),
      ...emptyBlocks.map((block) => ({
        id: `delete:${block.label}`,
        action: 'delete' as const,
        labels: [block.label],
        content: '',
        reason: '记忆块内容为空，建议删除',
      })),
    ]
    return {
      suggestions: fallback,
      reason: fallback.length > 0
        ? '模型暂不可用，已生成规则型整理建议'
        : '模型暂不可用，且没有规则型建议',
    }
  }
}

/**
 * 应用整理建议。合并写入首个 label 并删除其余块，压缩覆盖原块，删除移除块。
 * 全部通过现有记忆块版本与审计记录完成，用户可回滚。
 */
export async function applyMemoryCuration(
  agentId: string,
  suggestion: MemoryCurationSuggestion,
  updatedBy = 'personal-agent'
): Promise<{ applied: boolean; labels: string[] }> {
  const blocks = await getMemoryBlocks(agentId)
  const existing = new Map(blocks.map((block) => [block.label, block]))
  const labels = suggestion.labels.filter((label) => existing.has(label))
  if (labels.length === 0) return { applied: false, labels: [] }
  const { upsertMemoryBlock, deleteMemoryBlock } = await import('@/lib/memory-blocks')
  if (suggestion.action === 'delete') {
    for (const label of labels) {
      await deleteMemoryBlock(agentId, label)
    }
    return { applied: true, labels }
  }
  const target = labels[0]
  await upsertMemoryBlock({
    agentId,
    label: target,
    content: suggestion.content.slice(0, MAX_BLOCK_CHARS),
    pinned: existing.get(target)?.pinned ?? true,
    updatedBy,
  })
  if (suggestion.action === 'merge') {
    for (const label of labels.slice(1)) {
      await deleteMemoryBlock(agentId, label)
    }
  }
  return { applied: true, labels }
}
