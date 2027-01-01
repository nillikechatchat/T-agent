import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { validateMatrixIncomingInput } from '@/lib/matrix-incoming-input'

const hermes = vi.hoisted(() => ({ hermesChat: vi.fn(), HERMES_SYSTEM_PROMPT: 'system' }))
const bridge = vi.hoisted(() => ({ callBridge: vi.fn() }))
const inbox = vi.hoisted(() => ({ upsertInboxItem: vi.fn() }))

vi.mock('@/lib/hermes', () => hermes)
vi.mock('@/lib/matrix-proxy', () => bridge)
vi.mock('@/lib/personal-inbox', () => inbox)
vi.mock('@/lib/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/db')>()
  return {
    ...actual,
    db: {
      ...actual.db,
      groupConversation: { findFirst: vi.fn() },
      agent: { findFirst: vi.fn() },
    },
  }
})

import { db } from '@/lib/db'

import { POST as incoming } from '@/app/api/matrix/incoming/route'

const SECRET = 'test-bridge-secret'

function request(body: unknown, { secret = SECRET }: { secret?: string } = {}) {
  return new NextRequest('http://localhost/api/matrix/incoming', {
    method: 'POST',
    headers: secret ? { 'x-matrix-bridge-secret': secret } : {},
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

describe('Matrix incoming validation', () => {
  const originalEnv = process.env

  beforeEach(() => {
    vi.clearAllMocks()
    process.env = { ...originalEnv, MATRIX_INCOMING_SECRET: SECRET }
  })

  afterEach(() => {
    process.env = originalEnv
  })

  it('accepts a valid Matrix event', () => {
    expect(validateMatrixIncomingInput({
      roomId: '!room:matrix.org', body: 'hello', sender: '@u:matrix.org',
      originServerTs: Date.now(),
    }).ok).toBe(true)
  })

  it.each([
    [{ roomId: '', body: 'hi' }, 'roomId 无效'],
    [{ roomId: '!r:matrix.org', body: 123 }, 'body 无效'],
    [{ roomId: '!r:matrix.org', body: 'x'.repeat(16001) }, '消息内容过长'],
    [{ roomId: '!r:matrix.org', body: 'bad\u0000char' }, '消息内容包含非法控制字符'],
    [{ roomId: '!r:matrix.org', body: 'hi', originServerTs: -1 }, 'originServerTs 无效'],
    [{ roomId: '!r:matrix.org', body: 'hi', sender: { a: 1 } }, 'sender 必须是字符串'],
  ])('rejects malformed event %#', (payload, expected) => {
    const result = validateMatrixIncomingInput(payload)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toBe(expected)
  })

  it('rejects unauthorized and malformed bodies', async () => {
    expect((await incoming(request({ roomId: '!r:matrix.org', body: 'hi' }, { secret: '' }))).status).toBe(403)
    expect((await incoming(request('{bad'))).status).toBe(400)
    expect((await incoming(request({ roomId: '!r:matrix.org', body: 'x'.repeat(16001) }))).status).toBe(400)
    expect(hermes.hermesChat).not.toHaveBeenCalled()
  })

  it('does not leak internal LLM error messages to external Matrix rooms', async () => {
    vi.mocked(db.groupConversation.findFirst).mockResolvedValue(null)
    vi.mocked(db.agent.findFirst).mockResolvedValue({
      id: 'a1', name: 'Atlas', model: 'test-model', temperature: 0.7,
      systemPrompt: 'prompt', status: 'active',
    } as never)
    hermes.hermesChat.mockRejectedValue(new Error('OPENAI_API_KEY secret invalid'))
    bridge.callBridge.mockResolvedValue({ ok: true, eventId: 'e1' })
    const res = await incoming(request({
      roomId: '!r:matrix.org', body: 'hello', sender: '@u:matrix.org',
    }))
    expect(res.status).toBe(200)
    const sendCall = bridge.callBridge.mock.calls.find((call) => call[0] === '/api/matrix/send')
    const sentText = String((sendCall?.[1] as { body?: { text?: string } })?.body?.text || '')
    expect(sentText).not.toContain('secret')
    expect(sentText).toContain('请稍后重试')
  })
})
