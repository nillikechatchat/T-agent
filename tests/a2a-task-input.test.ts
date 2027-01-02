import { describe, expect, it } from 'vitest'
import {
  MAX_A2A_PARTS,
  MAX_A2A_TEXT_LENGTH,
  parseA2ATaskText,
} from '@/lib/a2a-task-input'

describe('A2A task message input', () => {
  it('extracts bounded parts and text', () => {
    expect(
      parseA2ATaskText({
        method: 'message/send',
        params: { message: { messageId: 'm_1', parts: [{ type: 'text', text: 'hello' }, { type: 'text', text: 'world' }] } },
      }),
    ).toEqual({ ok: true, value: { messageId: 'm_1', role: 'user', text: 'hello\n\nworld' } })
    expect(parseA2ATaskText({ text: 'plain', role: 'agent' })).toMatchObject({
      ok: true,
      value: { role: 'agent', text: 'plain' },
    })
  })

  it('rejects malformed, oversized and multi-part abuse', () => {
    expect(parseA2ATaskText(null).ok).toBe(false)
    expect(parseA2ATaskText({ params: {} }).ok).toBe(false)
    expect(parseA2ATaskText({ parts: [{ type: 'text', text: 123 }] }).ok).toBe(false)
    expect(
      parseA2ATaskText({ parts: Array.from({ length: MAX_A2A_PARTS + 1 }, () => ({ type: 'text', text: 'a' })) }).ok,
    ).toBe(false)
    expect(
      parseA2ATaskText({ parts: [{ type: 'text', text: 'a'.repeat(MAX_A2A_TEXT_LENGTH + 1) }] }).ok,
    ).toBe(false)
    expect(parseA2ATaskText({ messageId: 'x'.repeat(129), text: 'ok' }).ok).toBe(true)
  })
})
