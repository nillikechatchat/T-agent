import { chatCompletion, resolveModel } from '@/lib/llm'
import { getMemoryBlock, MAX_BLOCK_CHARS } from '@/lib/memory-blocks'
import { db } from '@/lib/db'

export const PROFILE_BLOCK_LABELS = [
  'user_prefs',
  'communication_style',
  'work_habits',
  'relationships',
] as const

export interface ProfileEvidence {
  traceId: string
  userInput: string
  assistantReply: string
  correction: string
  createdAt: string
}

export interface ProfileSuggestion {
  label: string
  content: string
  reason: string
  confidence: number
  evidenceCount: number
  evidence: ProfileEvidence[]
}

export interface ProfileSuggestionResult {
  suggestions: ProfileSuggestion[]
  evidenceCount: number
  reason: string
}

function parseSuggestions(
  content: string,
  evidenceCount: number,
  evidence: ProfileEvidence[]
): ProfileSuggestion[] {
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
      if (typeof record.content !== 'string' || !record.content.trim()) return null
      const label = typeof record.label === 'string' && (PROFILE_BLOCK_LABELS as readonly string[]).includes(record.label)
        ? record.label
        : 'user_prefs'
      return {
        label,
        content: record.content.trim().slice(0, MAX_BLOCK_CHARS),
        reason: typeof record.reason === 'string' ? record.reason.slice(0, 300) : '',
        confidence: typeof record.confidence === 'number'
          ? Math.min(1, Math.max(0, record.confidence))
          : 0.5,
        evidenceCount,
        evidence,
      }
    }).filter((item): item is ProfileSuggestion => Boolean(item)).slice(0, 4)
  } catch {
    return []
  }
}

/**
 * 从用户显式纠正中提炼画像更新建议。只返回候选，不自动写入记忆。
 * 证据不足或模型不可用时返回空建议，避免凭空生成用户画像。
 */
export async function suggestProfileUpdates(agentId: string): Promise<ProfileSuggestionResult> {
  const traces = await db.executionTrace.findMany({
    where: {
      agentId,
      feedback: 'corrected',
      correctionText: { not: null },
    },
    orderBy: { createdAt: 'desc' },
    take: 30,
    select: {
      id: true,
      userInput: true,
      finalReply: true,
      correctionText: true,
      createdAt: true,
    },
  })
  const evidence = traces.filter((trace) => trace.correctionText?.trim())
  const evidenceRefs: ProfileEvidence[] = evidence.slice(0, 5).map((trace) => ({
    traceId: trace.id,
    userInput: trace.userInput.slice(0, 300),
    assistantReply: trace.finalReply.slice(0, 300),
    correction: trace.correctionText?.slice(0, 500) || '',
    createdAt: trace.createdAt.toISOString(),
  }))
  if (evidence.length < 3) {
    return {
      suggestions: [],
      evidenceCount: evidence.length,
      reason: `至少需要 3 条明确纠正才能形成稳定画像，当前 ${evidence.length} 条`,
    }
  }

  const current = await getMemoryBlock(agentId, 'user_prefs')
  try {
    const model = await resolveModel()
    const result = await chatCompletion([
      {
        role: 'system',
        content: [
          '你是 Personal Agent 的画像提炼器。只输出 JSON：{"suggestions":[{"label":"user_prefs","content":"...","reason":"...","confidence":0.8}]}。',
          '规则：',
          '1. 只根据用户明确纠正提炼稳定偏好，不要把单次任务要求当成人格特征。',
          '2. label 只能是 user_prefs、communication_style、work_habits、relationships。',
          '3. 每条 content 是可直接写入常驻记忆的简洁陈述，不超过 300 字。',
          '4. 最多 4 条；证据不足时返回空数组。',
          '5. 不要包含密码、密钥、联系方式等敏感信息。',
        ].join('\n'),
      },
      {
        role: 'user',
        content: JSON.stringify({
          currentProfile: current?.content || '',
          corrections: evidence.map((trace) => ({
            userInput: trace.userInput.slice(0, 500),
            assistantReply: trace.finalReply.slice(0, 500),
            correction: trace.correctionText?.slice(0, 800) || '',
            at: trace.createdAt.toISOString(),
          })),
        }),
      },
    ], { model, temperature: 0.2, agentId, taskType: 'analysis' })
    const suggestions = parseSuggestions(result.content || '', evidence.length, evidenceRefs)
      .filter((suggestion) => !current?.content.includes(suggestion.content))
    return {
      suggestions,
      evidenceCount: evidence.length,
      reason: suggestions.length > 0 ? '基于近期明确纠正提炼' : '没有发现需要新增的稳定偏好',
    }
  } catch {
    return {
      suggestions: [],
      evidenceCount: evidence.length,
      reason: '画像模型暂不可用，请稍后重试',
    }
  }
}
