// ====================================================
// Session Compaction：长会话结构化压缩
// 当对话历史接近预算上限时，将较早的消息折叠为一份确定性摘要，
// 同时保留关键事实（文件路径、工具决策、用户约束），
// 避免 KV-cache 前缀漂移与早期上下文被静默丢弃。
// ====================================================

export interface CompactableMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string
  [key: string]: unknown
}

export interface CompactionOptions {
  budgetChars?: number
  triggerRatio?: number
  keepRecent?: number
  keepFirstUser?: boolean
}

export interface CompactionResult {
  messages: CompactableMessage[]
  compacted: boolean
  summary: string
  pinnedFacts: string[]
  droppedMessages: number
  originalChars: number
  compactedChars: number
}

const DEFAULT_BUDGET_CHARS = 48_000
const DEFAULT_TRIGGER_RATIO = 0.7
const DEFAULT_KEEP_RECENT = 8

const FILE_PATH_PATTERN = /(?:[A-Za-z]:\\[^\s"'`]+|\/[\w./-]{3,}|[\w./-]+\.(?:ts|tsx|js|jsx|mbt|py|go|rs|java|json|md|sql|yml|yaml|prisma))/g
const DECISION_PATTERN = /(?:决定|确认|采用|使用|不要|必须|禁止|约定|decision|decided|must|never|always)/i

function totalChars(messages: CompactableMessage[]): number {
  return messages.reduce((sum, message) => sum + (message.content?.length || 0), 0)
}

/** 提取关键事实：文件路径 + 明确决策，作为压缩后必须保留的钉子 */
export function extractPinnedFacts(messages: CompactableMessage[], limit = 24): string[] {
  const facts = new Set<string>()
  for (const message of messages) {
    if (message.role === 'system' || !message.content) continue
    const paths = message.content.match(FILE_PATH_PATTERN)
    if (paths) {
      for (const path of paths) {
        if (path.length <= 120) facts.add(`文件: ${path}`)
        if (facts.size >= limit) return Array.from(facts)
      }
    }
    if (DECISION_PATTERN.test(message.content)) {
      const line = message.content
        .split(/\r?\n/)
        .find((item) => DECISION_PATTERN.test(item))
      if (line) facts.add(`决策: ${line.trim().slice(0, 160)}`)
      if (facts.size >= limit) return Array.from(facts)
    }
  }
  return Array.from(facts)
}

export function shouldCompact(
  messages: CompactableMessage[],
  options: CompactionOptions = {}
): boolean {
  const budget = options.budgetChars ?? DEFAULT_BUDGET_CHARS
  const ratio = options.triggerRatio ?? DEFAULT_TRIGGER_RATIO
  return totalChars(messages) > budget * ratio
}

function summarizeBlock(messages: CompactableMessage[], facts: string[]): string {
  const userIntents: string[] = []
  const assistantOutcomes: string[] = []
  const toolNames = new Set<string>()

  for (const message of messages) {
    const text = (message.content || '').replace(/\s+/g, ' ').trim()
    if (!text) continue
    if (message.role === 'user') {
      if (userIntents.length < 12) userIntents.push(`- ${text.slice(0, 200)}`)
    } else if (message.role === 'assistant') {
      if (assistantOutcomes.length < 8) assistantOutcomes.push(`- ${text.slice(0, 200)}`)
    } else if (message.role === 'tool') {
      const match = text.match(/"tool"\s*:\s*"([^"]+)"/)
      if (match) toolNames.add(match[1])
    }
  }

  const lines: string[] = ['## 会话压缩摘要（较早对话已折叠，以下事实仍有效）']
  if (userIntents.length > 0) lines.push('### 用户诉求', ...userIntents)
  if (assistantOutcomes.length > 0) lines.push('### 已给出的结论', ...assistantOutcomes)
  if (toolNames.size > 0) lines.push(`### 已使用的工具\n- ${Array.from(toolNames).join(', ')}`)
  if (facts.length > 0) lines.push('### 必须保留的关键事实', ...facts.map((fact) => `- ${fact}`))
  lines.push('### 说明', '- 上述内容来自更早的对话，请与后续消息保持一致，不要重复已完成的步骤。')
  return lines.join('\n')
}

/**
 * 确定性压缩：不调用 LLM，结果可复现。
 * - 保留全部 system 消息
 * - 保留最近 keepRecent 条消息
 * - 可选保留首条 user 消息（原始诉求）
 * - 中间部分折叠为结构化摘要
 */
export function compactSessionHistory(
  messages: CompactableMessage[],
  options: CompactionOptions = {}
): CompactionResult {
  const originalChars = totalChars(messages)
  const keepRecent = Math.max(2, options.keepRecent ?? DEFAULT_KEEP_RECENT)

  if (!shouldCompact(messages, options) || messages.length <= keepRecent + 2) {
    return {
      messages,
      compacted: false,
      summary: '',
      pinnedFacts: extractPinnedFacts(messages),
      droppedMessages: 0,
      originalChars,
      compactedChars: originalChars,
    }
  }

  const systemMessages = messages.filter((message) => message.role === 'system')
  const nonSystem = messages.filter((message) => message.role !== 'system')
  const firstUserIndex = nonSystem.findIndex((message) => message.role === 'user')
  const keepFirstUser = options.keepFirstUser !== false && firstUserIndex >= 0

  const recentStart = Math.max(0, nonSystem.length - keepRecent)
  const older = nonSystem.slice(0, recentStart)
  const recent = nonSystem.slice(recentStart)
  const preservedFirstUser = keepFirstUser && firstUserIndex < recentStart ? nonSystem[firstUserIndex] : null
  const folded = preservedFirstUser
    ? older.filter((message) => message !== preservedFirstUser)
    : older

  const facts = extractPinnedFacts(folded)

  if (folded.length === 0) {
    return {
      messages,
      compacted: false,
      summary: '',
      pinnedFacts: facts,
      droppedMessages: 0,
      originalChars,
      compactedChars: originalChars,
    }
  }

  const summary = summarizeBlock(folded, facts)
  // 防御性护栏：若折叠摘要并未比被折叠的消息更短，则压缩无收益（甚至会膨胀），
  // 直接放弃压缩，避免为节省预算反而放大上下文。
  const foldedChars = totalChars(folded)
  if (summary.length >= foldedChars) {
    return {
      messages,
      compacted: false,
      summary: '',
      pinnedFacts: facts,
      droppedMessages: 0,
      originalChars,
      compactedChars: originalChars,
    }
  }
  const summaryMessage: CompactableMessage = {
    role: 'user',
    content: summary,
    compacted: true,
  }

  const compactedMessages: CompactableMessage[] = [
    ...systemMessages,
    ...(preservedFirstUser ? [preservedFirstUser] : []),
    summaryMessage,
    ...recent,
  ]

  return {
    messages: compactedMessages,
    compacted: true,
    summary,
    pinnedFacts: facts,
    droppedMessages: folded.length,
    originalChars,
    compactedChars: totalChars(compactedMessages),
  }
}
