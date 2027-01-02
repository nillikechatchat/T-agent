import { describe, expect, it } from 'vitest'
import {
  MAX_CHAT_COMMAND_TEXT_LENGTH,
  parseChatToolInput,
} from '@/lib/chat-tool-input'

describe('chat tool input validation', () => {
  it('accepts quick commands and bounded execute commands', () => {
    expect(parseChatToolInput({ action: 'quick_commands' })).toEqual({
      ok: true,
      value: { action: 'quick_commands', text: '' },
    })
    expect(
      parseChatToolInput({
        action: 'execute_command',
        params: { command: 'search', text: '  MoonBit  ', agentId: 'agent_1' },
      }),
    ).toEqual({
      ok: true,
      value: { action: 'execute_command', command: 'search', text: 'MoonBit', agentId: 'agent_1' },
    })
  })

  it('rejects invalid action, params, command names and oversized text', () => {
    expect(parseChatToolInput(null).ok).toBe(false)
    expect(parseChatToolInput({ action: 'unknown' }).ok).toBe(false)
    expect(parseChatToolInput({ action: 'execute_command' }).ok).toBe(false)
    expect(
      parseChatToolInput({ action: 'execute_command', params: { command: 'search;drop', text: 'x' } }).ok,
    ).toBe(false)
    expect(
      parseChatToolInput({
        action: 'execute_command',
        params: { command: 'summarize', text: 'a'.repeat(MAX_CHAT_COMMAND_TEXT_LENGTH + 1) },
      }).ok,
    ).toBe(false)
    expect(
      parseChatToolInput({
        action: 'execute_command',
        params: { command: 'dream', text: '', agentId: '../etc/passwd' },
      }).ok,
    ).toBe(false)
  })
})
