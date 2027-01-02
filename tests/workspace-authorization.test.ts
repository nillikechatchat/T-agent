import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  requireAgentAccess: vi.fn(),
  requireAgentWriteAccess: vi.fn(),
  ensureWorkspace: vi.fn(),
  writeFile: vi.fn(),
  deleteFile: vi.fn(),
  loggerError: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/agent-access', () => ({
  requireAgentAccess: mocks.requireAgentAccess,
  requireAgentWriteAccess: mocks.requireAgentWriteAccess,
}))
vi.mock('@/lib/workspace', () => ({
  listFiles: vi.fn(async () => []),
  readFile: vi.fn(async () => 'text'),
  writeFile: mocks.writeFile,
  deleteFile: mocks.deleteFile,
  ensureWorkspace: mocks.ensureWorkspace,
  getWorkspacePath: vi.fn(() => 'D:\\workspace'),
  validatePath: vi.fn(() => true),
}))
vi.mock('@/lib/logger', () => ({ logger: { error: mocks.loggerError } }))

import { POST as writeWorkspace } from '@/app/api/workspace/[agentId]/route'
import { DELETE as deleteWorkspaceFile } from '@/app/api/workspace/[agentId]/file/route'

const context = { params: Promise.resolve({ agentId: 'a1' }) }

describe('workspace write authorization', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    mocks.requireAgentAccess.mockResolvedValue(true)
    mocks.requireAgentWriteAccess.mockResolvedValue(false)
  })

  it('rejects writes and deletes for non-owners', async () => {
    const write = new NextRequest('http://localhost/api/workspace/a1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: 'notes.md', content: 'hello' }),
    })
    const del = new NextRequest('http://localhost/api/workspace/a1/file?path=notes.md', { method: 'DELETE' })
    expect((await writeWorkspace(write, context)).status).toBe(404)
    expect((await deleteWorkspaceFile(del, context)).status).toBe(404)
    expect(mocks.writeFile).not.toHaveBeenCalled()
    expect(mocks.deleteFile).not.toHaveBeenCalled()
  })

  it('returns 400 for malformed JSON bodies', async () => {
    mocks.requireAgentWriteAccess.mockResolvedValue(true)
    const write = new NextRequest('http://localhost/api/workspace/a1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{bad json',
    })
    expect((await writeWorkspace(write, context)).status).toBe(400)
  })
})
