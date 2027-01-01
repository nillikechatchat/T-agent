import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { validateAgentInput } from '@/lib/agent-input'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
const llm = vi.hoisted(() => ({ resolveModel: vi.fn() }))

vi.mock('@/lib/session-guard', () => sessionGuard)
vi.mock('@/lib/llm', () => llm)

import { POST as createAgent } from '@/app/api/agents/route'
import { PATCH as patchAgent } from '@/app/api/agents/[id]/route'

const userSession = { ok: true, userId: 'user-1', role: 'user' }

function request(path: string, body: unknown, method = 'POST') {
  return new NextRequest(`http://localhost${path}`, {
    method,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

describe('agent input validation', () => {
  it('accepts a valid agent definition', () => {
    const result = validateAgentInput({
      name: 'Helper', description: 'Test agent', type: 'coder',
      temperature: 0.3, runtimeConfig: { timeout: 30 },
      tags: 'coding,test',
    })
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.value.runtimeConfig).toBe('{"timeout":30}')
  })

  it.each([
    [{ name: 'A', description: 'D', type: 'arbitrary' }, 'type 不支持'],
    [{ name: 'A', description: 'D', type: 'assistant', temperature: 5 }, 'temperature 必须是 0 到 2 之间的数字'],
    [{ name: 'A', description: 'D', type: 'assistant', temperature: '0.5' }, 'temperature 必须是 0 到 2 之间的数字'],
    [{ name: 'A', description: 'D', type: 'assistant', status: 'root' }, 'status 不支持'],
    [{ name: 'A', description: 'D', type: 'assistant', runtime: 'shell' }, 'runtime 不支持'],
    [{ name: 'A', description: 'D', type: 'assistant', runtimeConfig: 'not json' }, 'runtimeConfig 不是合法 JSON'],
    [{ name: 'A', description: 'D', type: 'assistant', runtimeConfig: '[1,2]' }, 'runtimeConfig 必须是 JSON 对象'],
    [{ name: 'A', description: 'D', type: 'assistant', createdBy: 'other-user' }, '不支持的字段: createdBy'],
    [{ name: 'A', description: 'D', type: 'assistant', _versionNote: 'x'.repeat(501) }, '_versionNote 不能超过 500 字符'],
    [{ description: 'D', type: 'assistant' }, 'name 必须是字符串'],
  ])('rejects invalid payload %#', (payload, expected) => {
    const result = validateAgentInput(payload)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toBe(expected)
  })

  it('supports partial PATCH input including version notes', () => {
    const result = validateAgentInput({ temperature: 1.1, _versionNote: '调整温度' }, { partial: true })
    expect(result.ok).toBe(true)
  })
})

describe('agent routes enforce validation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionGuard.requireSession.mockResolvedValue(userSession)
    llm.resolveModel.mockResolvedValue('default-model')
  })

  it('rejects unknown type on creation', async () => {
    const res = await createAgent(request('/api/agents', {
      name: 'Evil', description: 'Bad type', type: 'superadmin',
    }))
    expect(res.status).toBe(400)
    expect(db.agent.create).not.toHaveBeenCalled()
  })

  it('rejects unknown fields on PATCH without touching the database', async () => {
    vi.mocked(db.agent.findUnique).mockResolvedValue({
      id: 'agent-1', createdBy: 'user-1', name: 'Mine',
    } as never)
    const res = await patchAgent(request('/api/agents/agent-1', { successRate: 100 }, 'PATCH'), {
      params: Promise.resolve({ id: 'agent-1' }),
    })
    expect(res.status).toBe(400)
    expect(db.agent.update).not.toHaveBeenCalled()
  })

  it('does not leak internal error messages on 500', async () => {
    vi.mocked(db.agent.create).mockRejectedValue(new Error('SQLITE_CONSTRAINT secret detail'))
    const res = await createAgent(request('/api/agents', {
      name: 'Valid', description: 'Valid description', type: 'assistant',
    }))
    expect(res.status).toBe(500)
    const body = await res.json()
    expect(body.error).not.toContain('secret')
  })
})
