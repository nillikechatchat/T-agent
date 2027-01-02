import { isBoundedToolArgs, MAX_TOOL_ARGS_BYTES } from '@/lib/tool-call-input'

export const MAX_CHAT_COMMAND_TEXT_LENGTH = 4_000
export const MAX_CHAT_COMMAND_NAME_LENGTH = 64
export const MAX_CHAT_COMMAND_AGENT_ID_LENGTH = 128

export interface ChatToolInput {
  action: string
  command?: string
  text: string
  agentId?: string
}

export type ChatToolInputResult =
  | { ok: true; value: ChatToolInput }
  | { ok: false; error: string }

export function parseChatToolInput(body: unknown): ChatToolInputResult {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: '请求体必须是 JSON 对象' }
  }
  const record = body as Record<string, unknown>
  const action = record.action
  if (typeof action !== 'string' || (action !== 'quick_commands' && action !== 'execute_command')) {
    return { ok: false, error: '未知 action' }
  }
  if (action === 'quick_commands') {
    return { ok: true, value: { action, text: '' } }
  }

  const params = record.params
  if (!isBoundedToolArgs(params)) {
    return {
      ok: false,
      error: `params 必须是 JSON 对象，且不超过 ${Math.floor(MAX_TOOL_ARGS_BYTES / 1024)}KB`,
    }
  }
  const payload = (params ?? {}) as Record<string, unknown>
  const command = payload.command
  if (
    typeof command !== 'string' ||
    !command.trim() ||
    command.length > MAX_CHAT_COMMAND_NAME_LENGTH ||
    !/^[a-z_]+$/.test(command)
  ) {
    return { ok: false, error: '未知指令' }
  }

  const rawText = payload.text ?? ''
  if (typeof rawText !== 'string' || rawText.length > MAX_CHAT_COMMAND_TEXT_LENGTH) {
    return {
      ok: false,
      error: `text 必须是字符串且不超过 ${MAX_CHAT_COMMAND_TEXT_LENGTH} 字符`,
    }
  }

  const agentId = payload.agentId
  if (agentId !== undefined && agentId !== null) {
    if (
      typeof agentId !== 'string' ||
      agentId.length > MAX_CHAT_COMMAND_AGENT_ID_LENGTH ||
      !/^[A-Za-z0-9_-]+$/.test(agentId)
    ) {
      return { ok: false, error: 'agentId 格式无效' }
    }
  }

  return {
    ok: true,
    value: {
      action,
      command,
      text: rawText.trim(),
      agentId: typeof agentId === 'string' ? agentId : undefined,
    },
  }
}
