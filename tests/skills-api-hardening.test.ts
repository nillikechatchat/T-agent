import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  findMany: vi.fn(),
  findUnique: vi.fn(),
  createSkill: vi.fn(),
  updateSkill: vi.fn(),
  deleteSkill: vi.fn(),
  loggerError: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/db', () => ({
  db: { skill: { findMany: mocks.findMany, findUnique: mocks.findUnique } },
}))
vi.mock('@/lib/skills', () => ({
  createSkill: mocks.createSkill,
  updateSkill: mocks.updateSkill,
  deleteSkill: mocks.deleteSkill,
  rowToSkill: (row: unknown) => row,
}))
vi.mock('@/lib/logger', () => ({ logger: { error: mocks.loggerError } }))

import { GET as listSkills, POST as createSkillRoute } from '@/app/api/skills/route'
import { PATCH as updateSkillRoute, DELETE as deleteSkillRoute } from '@/app/api/skills/[id]/route'

const context = { params: Promise.resolve({ id: 's1' }) }
const jsonRequest = (url: string, method: string, body?: unknown) =>
  new NextRequest(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })

describe('skills API authorization and validation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    mocks.findMany.mockResolvedValue([])
    mocks.findUnique.mockResolvedValue({ id: 's1', name: 'demo', content: '', isBuiltin: false })
  })

  it('blocks non-admin skill mutations', async () => {
    expect((await createSkillRoute(jsonRequest('http://localhost/api/skills', 'POST', { name: 'evil' }))).status).toBe(403)
    expect((await updateSkillRoute(jsonRequest('http://localhost/api/skills/s1', 'PATCH', { enabled: false }), context)).status).toBe(403)
    expect((await deleteSkillRoute(jsonRequest('http://localhost/api/skills/s1', 'DELETE'), context)).status).toBe(403)
    expect(mocks.createSkill).not.toHaveBeenCalled()
    expect(mocks.updateSkill).not.toHaveBeenCalled()
    expect(mocks.deleteSkill).not.toHaveBeenCalled()
  })

  it('validates admin skill payloads before writing', async () => {
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'admin-1', role: 'admin' })
    expect((await createSkillRoute(jsonRequest('http://localhost/api/skills', 'POST', { name: 'ok', isBuiltin: true }))).status).toBe(400)
    expect((await createSkillRoute(jsonRequest('http://localhost/api/skills', 'POST', { name: 'ok', category: 'unknown' }))).status).toBe(400)
    expect((await updateSkillRoute(jsonRequest('http://localhost/api/skills/s1', 'PATCH', { tools: [123] }), context)).status).toBe(400)
    expect(mocks.createSkill).not.toHaveBeenCalled()
    expect(mocks.updateSkill).not.toHaveBeenCalled()
  })

  it('does not expose raw internal errors', async () => {
    mocks.findMany.mockRejectedValue(new Error('DB_SECRET leaked'))
    const res = await listSkills(jsonRequest('http://localhost/api/skills', 'GET'))
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: '获取技能列表失败' })
    expect(mocks.loggerError).toHaveBeenCalled()
  })
})
