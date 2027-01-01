import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import {
  validateMatrixCreateRoomInput,
  validateMatrixInviteInput,
  validateMatrixJoinRoomInput,
  validateMatrixSendInput,
} from '@/lib/matrix-room-input'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
const bridge = vi.hoisted(() => ({ callBridge: vi.fn() }))

vi.mock('@/lib/session-guard', () => sessionGuard)
vi.mock('@/lib/matrix-proxy', () => bridge)

import { POST as send } from '@/app/api/matrix/send/route'
import { POST as invite } from '@/app/api/matrix/invite/route'
import { POST as joinRoom } from '@/app/api/matrix/join-room/route'
import { POST as createRoom } from '@/app/api/matrix/create-room/route'

const userSession = { ok: true, userId: 'user-1', role: 'user' }

function request(path: string, body: unknown) {
  return new NextRequest(`http://localhost${path}`, {
    method: 'POST',
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

describe('Matrix room input validation', () => {
  it('accepts valid payloads', () => {
    expect(validateMatrixSendInput({ roomId: '!room:matrix.org', text: 'hello' }).ok).toBe(true)
    expect(validateMatrixInviteInput({ roomId: '!room:matrix.org', userId: '@bot:matrix.org' }).ok).toBe(true)
    expect(validateMatrixJoinRoomInput({ roomIdOrAlias: '#general:matrix.org', viaServers: ['matrix.org'] }).ok).toBe(true)
    expect(validateMatrixCreateRoomInput({ name: 'Team', invitees: ['@a:matrix.org'], isPrivate: true }).ok).toBe(true)
  })

  it.each([
    [{ roomId: '!r:matrix.org', text: 123 }, 'text 必须是字符串'],
    [{ roomId: '!r:matrix.org\nBAD', text: 'hi' }, 'roomId 包含非法控制字符'],
    [{ roomId: '!r:matrix.org', text: 'hi', admin: true }, '不支持的字段: admin'],
    [{ roomId: 1, userId: '@a:matrix.org' }, 'roomId 必须是字符串'],
    [{ roomIdOrAlias: '#a:matrix.org', viaServers: 'matrix.org' }, 'viaServers 必须是字符串数组'],
    [{ name: 'Team', invitees: [123] }, 'invitees 必须是字符串'],
    [{ name: 'Team', isPrivate: 'yes' }, 'isPrivate 必须是布尔值'],
  ])('rejects malformed payload %#', (payload, expected) => {
    const validator = 'text' in payload
      ? validateMatrixSendInput
      : 'userId' in payload
        ? validateMatrixInviteInput
        : 'roomIdOrAlias' in payload
          ? validateMatrixJoinRoomInput
          : validateMatrixCreateRoomInput
    const result = validator(payload)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toBe(expected)
  })
})

describe('Matrix room routes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionGuard.requireSession.mockResolvedValue(userSession)
    bridge.callBridge.mockResolvedValue({ ok: true })
  })

  it.each([
    ['/api/matrix/send', { roomId: '!r:matrix.org', text: 42 }],
    ['/api/matrix/invite', { roomId: '!r:matrix.org', userId: '@bad\n:matrix.org' }],
    ['/api/matrix/join-room', { roomIdOrAlias: '#r:matrix.org', viaServers: [null] }],
    ['/api/matrix/create-room', { name: 'Team', extra: 'unexpected' }],
  ])('rejects invalid payload on %s before calling bridge', async (path, body) => {
    const handler = path.endsWith('/send')
      ? send
      : path.endsWith('/invite')
        ? invite
        : path.endsWith('/join-room')
          ? joinRoom
          : createRoom
    const res = await handler(request(path, body))
    expect(res.status).toBe(400)
    expect(bridge.callBridge).not.toHaveBeenCalled()
  })

  it('forwards validated payload to bridge', async () => {
    const res = await send(request('/api/matrix/send', { roomId: '!r:matrix.org', text: 'hello' }))
    expect(res.status).toBe(200)
    expect(bridge.callBridge).toHaveBeenCalledWith('/api/matrix/send', expect.objectContaining({
      body: { roomId: '!r:matrix.org', text: 'hello' },
    }))
  })
})
