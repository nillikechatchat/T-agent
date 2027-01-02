import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  rateLimit: vi.fn(),
  loggerError: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/rate-limit', () => ({ rateLimit: mocks.rateLimit }))
vi.mock('@/lib/logger', () => ({ logger: { error: mocks.loggerError } }))
vi.mock('fs/promises', () => ({
  writeFile: vi.fn(async () => { throw new Error('EACCES: permission denied, open D:\\secret\\upload') }),
  mkdir: vi.fn(async () => {}),
}))
vi.mock('fs', () => ({ existsSync: () => true }))

import { POST } from '@/app/api/chat/upload/route'
import { validateUploadedFile } from '@/lib/security'

describe('chat upload error sanitization', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    mocks.rateLimit.mockResolvedValue(null)
  })

  it('logs disk errors server-side and returns a generic client message', async () => {
    const form = new FormData()
    form.set('file', new File(['hello'], 'notes.txt', { type: 'text/plain' }))
    const res = await POST(new NextRequest('http://localhost/api/chat/upload', {
      method: 'POST',
      body: form,
    }))
    expect(res.status).toBe(500)
    const body = await res.json()
    expect(body.error).not.toContain('D:\\secret')
    expect(body.error).not.toContain('EACCES')
    expect(mocks.loggerError).toHaveBeenCalledTimes(1)
  })

  it('rejects oversized multipart bodies before parsing', async () => {
    const res = await POST(new NextRequest('http://localhost/api/chat/upload', {
      method: 'POST',
      headers: { 'content-length': String(6 * 1024 * 1024) },
      body: new FormData(),
    }))
    expect(res.status).toBe(413)
    const body = await res.json()
    expect(body.error).toContain('文件过大')
  })

  it('rejects svg uploads that can carry script', () => {
    expect(validateUploadedFile('diagram.svg', 1024, 'image/svg+xml').valid).toBe(false)
  })
})
