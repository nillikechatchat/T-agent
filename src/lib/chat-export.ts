export interface ExportConversationInput {
  id: string
  title: string
  createdAt: string
  updatedAt: string
  agentName?: string
}

export interface ExportMessageInput {
  id: string
  role: string
  content: string
  createdAt: string
  agentName?: string
}

export interface ExportMessageWithAgentInput extends ExportMessageInput {
  agentId?: string
}

export function formatExportTimestamp(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString('zh-CN', { hour12: false })
}

export function makeConversationFilename(title: string): string {
  const safeTitle = title
    .replace(/[\\/:*?"<>|\u0000-\u001F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
  return `${safeTitle || 'conversation'}.md`
}

function escapeDocumentTitle(title: string): string {
  return title.replace(/\\/g, '\\\\').replace(/]/g, '\\]')
}

function roleLabel(message: ExportMessageInput): string {
  if (message.role === 'user') return '用户'
  if (message.role === 'assistant') {
    return message.agentName ? `智能体 ${message.agentName}` : '智能体'
  }
  return message.role || '消息'
}

export function renderConversationMarkdown(
  conversation: ExportConversationInput,
  messages: ExportMessageInput[]
): string {
  const lines = [
    `# ${escapeDocumentTitle(conversation.title || '未命名对话')}`,
    '',
    `- 导出时间：${formatExportTimestamp(new Date().toISOString())}`,
    `- 智能体：${conversation.agentName || '未知'}`,
    `- 创建时间：${formatExportTimestamp(conversation.createdAt)}`,
    `- 最后更新：${formatExportTimestamp(conversation.updatedAt)}`,
    `- 消息数量：${messages.length}`,
    '',
    '---',
    '',
  ]

  if (messages.length === 0) {
    lines.push('_该会话暂无消息。_')
  } else {
    for (const message of messages) {
      lines.push(`## ${roleLabel(message)}`, '')
      lines.push(`_${formatExportTimestamp(message.createdAt)}_`, '')
      lines.push(message.content.trim() || '_（空消息）_', '')
    }
  }

  return lines.join('\n')
}

export function renderGroupConversationMarkdown(
  conversation: ExportConversationInput,
  description: string,
  messages: ExportMessageWithAgentInput[]
): string {
  const lines = [
    `# ${escapeDocumentTitle(conversation.title || '未命名群聊')}`,
    '',
    `- 导出时间：${formatExportTimestamp(new Date().toISOString())}`,
    ...(description ? [`- 群聊说明：${description}`] : []),
    `- 创建时间：${formatExportTimestamp(conversation.createdAt)}`,
    `- 最后更新：${formatExportTimestamp(conversation.updatedAt)}`,
    `- 消息数量：${messages.length}`,
    '',
    '---',
    '',
  ]

  if (messages.length === 0) {
    lines.push('_该群聊暂无消息。_')
  } else {
    for (const message of messages) {
      const label = message.role === 'user'
        ? '用户'
        : message.agentName
          ? `智能体 ${message.agentName}`
          : message.role || '消息'
      lines.push(`## ${label}`, '')
      lines.push(`_${formatExportTimestamp(message.createdAt)}_`, '')
      lines.push(message.content.trim() || '_（空消息）_', '')
    }
  }

  return lines.join('\n')
}
