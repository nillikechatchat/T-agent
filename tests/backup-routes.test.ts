import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
const backup = vi.hoisted(() => ({
  createBackup: vi.fn(),
  listBackups: vi.fn(),
  restoreBackup: vi.fn(),
  deleteBackup: vi.fn(),
  isValidBackupName: vi.fn((name: string) => /^backup-[0-9]{8}-[0-9]{6}-[a-f0-9]{8}\.tar\.gz$/.test(name)),
  readBackupFile: vi.fn(),
}))
const audit = vi.hoisted(() => ({ recordAudit: vi.fn() }))

vi.mock('@/lib/session-guard', () => sessionGuard)
vi.mock('@/lib/backup', () => backup)
vi.mock('@/lib/protocol-stack/audit-log', () => audit)

import { POST as createRoute } from '@/app/api/system/backups/route'
import { DELETE as deleteRoute } from '@/app/api/system/backups/[name]/route'
import { POST as restoreRoute } from '@/app/api/system/backups/[name]/restore/route'

const adminSession = { ok: true, userId: 'admin-1', role: 'admin' }
const VALID_NAME = 'backup-20270101-120000-a1b2c3d4.tar.gz'

function request(path: string, method = 'GET', body?: unknown) {
  return new NextRequest(`http://localhost${path}`, {
    method,
    body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)),
  })
}

describe('system backup routes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionGuard.requireSession.mockResolvedValue(adminSession)
  })

  it('does not leak internal errors on create failure', async () => {
    backup.createBackup.mockRejectedValue(new Error('/secret/backup/path failed'))
    const res = await createRoute(request('/api/system/backups', 'POST'))
    expect(res.status).toBe(500)
    expect((await res.json()).error).not.toContain('secret')
  })

  it('requires explicit confirm:true before restore', async () => {
    backup.restoreBackup.mockResolvedValue({
      safetyBackup: 'safety', restoredFiles: [], manifest: { createdAt: '2027-01-01' },
    })
    const res = await restoreRoute(
      request(`/api/system/backups/${VALID_NAME}/restore`, 'POST', { confirm: 'true' }),
      { params: Promise.resolve({ name: VALID_NAME }) },
    )
    expect(res.status).toBe(400)
    expect(backup.restoreBackup).not.toHaveBeenCalled()
  })

  it('rejects malformed JSON on restore', async () => {
    const res = await restoreRoute(
      request(`/api/system/backups/${VALID_NAME}/restore`, 'POST', '{bad'),
      { params: Promise.resolve({ name: VALID_NAME }) },
    )
    expect(res.status).toBe(400)
    expect(backup.restoreBackup).not.toHaveBeenCalled()
  })

  it('does not leak internal errors on restore failure', async () => {
    backup.restoreBackup.mockRejectedValue(new Error('/secret/path corrupt'))
    const res = await restoreRoute(
      request(`/api/system/backups/${VALID_NAME}/restore`, 'POST', { confirm: true }),
      { params: Promise.resolve({ name: VALID_NAME }) },
    )
    expect(res.status).toBe(500)
    expect((await res.json()).error).not.toContain('secret')
  })

  it('rejects invalid backup names and hides delete failures', async () => {
    const invalid = await deleteRoute(
      request('/api/system/backups/..%2Fetc%2Fpasswd', 'DELETE'),
      { params: Promise.resolve({ name: '../etc/passwd' }) },
    )
    expect(invalid.status).toBe(400)
    expect(backup.deleteBackup).not.toHaveBeenCalled()

    backup.deleteBackup.mockRejectedValue(new Error('/secret/path'))
    const failed = await deleteRoute(
      request(`/api/system/backups/${VALID_NAME}`, 'DELETE'),
      { params: Promise.resolve({ name: VALID_NAME }) },
    )
    expect(failed.status).toBe(500)
    expect((await failed.json()).error).not.toContain('secret')
  })
})
