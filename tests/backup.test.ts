import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { promises as fs } from 'fs'
import path from 'path'
import os from 'os'
import zlib from 'zlib'

// 备份模块依赖 DATABASE_URL 解析 SQLite 路径，测试中使用临时数据库文件
import { isValidBackupName } from '@/lib/backup'

describe('backup 文件名校验', () => {
  it('接受标准备份文件名', () => {
    expect(isValidBackupName('backup-20260101-120000-a1b2c3d4.tar.gz')).toBe(true)
  })

  it('拒绝路径穿越与非法名称', () => {
    for (const name of [
      '../../etc/passwd',
      'backup-20260101-120000-a1b2c3d4.tar.gz/../../x',
      'backup.tar.gz',
      'backup-2026-12-01.tar.gz',
      'BACKUP-20260101-120000-a1b2c3d4.tar.gz',
      'backup-20260101-120000-a1b2c3d4.tar',
      '',
    ]) {
      expect(isValidBackupName(name)).toBe(false)
    }
  })
})

describe('backup tar 打包与解包往返', () => {
  let dir: string

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'tagent-backup-'))
  })

  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {})
  })

  it('归档可被 gunzip 并保留条目内容', async () => {
    const { __testing } = await import('@/lib/backup')
    const tar = __testing.buildTar([
      { name: 'manifest.json', data: Buffer.from('{"version":1}', 'utf8') },
      { name: 'workspaces/a1/notes.md', data: Buffer.from('hello', 'utf8') },
    ])
    const gz = zlib.gzipSync(tar)
    const roundTrip = __testing.readTar(zlib.gunzipSync(gz))

    expect(roundTrip.map((e) => e.name)).toEqual(['manifest.json', 'workspaces/a1/notes.md'])
    expect(roundTrip[0].data.toString('utf8')).toBe('{"version":1}')
    expect(roundTrip[1].data.toString('utf8')).toBe('hello')
  })

  it('空归档不产生条目', async () => {
    const { __testing } = await import('@/lib/backup')
    expect(__testing.readTar(__testing.buildTar([]))).toEqual([])
  })

  it('拒绝归档内的路径穿越条目', async () => {
    const { __testing } = await import('@/lib/backup')
    expect(() => __testing.resolveSafeJoin(dir, '../../evil.txt')).toThrow(/非法/)
    expect(() => __testing.resolveSafeJoin(dir, '/etc/passwd')).toThrow(/非法/)
    // 合法子路径应通过
    expect(__testing.resolveSafeJoin(dir, 'workspaces/a1/x.md')).toBe(
      path.join(dir, 'workspaces', 'a1', 'x.md')
    )
  })

  it('超过 100 字节的路径通过 prefix 字段完整保留', async () => {
    const { __testing } = await import('@/lib/backup')
    // 总长 >100 字节，需拆入 ustar 的 prefix 字段（单段目录名不可超过 100 字节）
    const longName = `workspaces/${'a'.repeat(60)}/${'b'.repeat(60)}/file.txt`
    const tar = __testing.buildTar([{ name: longName, data: Buffer.from('x', 'utf8') }])
    const entries = __testing.readTar(tar)
    expect(entries).toHaveLength(1)
    expect(entries[0].name).toBe(longName)
    expect(entries[0].data.toString('utf8')).toBe('x')
  })

  it('无法用 ustar 表达的路径明确报错，而不是静默截断', async () => {
    const { __testing } = await import('@/lib/backup')
    // 单段目录名 > 100 字节：ustar 无法表达
    const tooLong = `workspaces/${'a'.repeat(150)}/file.txt`
    expect(() => __testing.buildTar([{ name: tooLong, data: Buffer.from('x') }])).toThrow()
  })
})

// ====================================================
// 端到端：创建 → 破坏 → 恢复
// 用 mock 替代真实 SQLite（VACUUM INTO 不可用时回退为文件复制），
// 重点验证归档、清单、目录覆盖与安全快照这条链路。
// ====================================================
vi.mock('@/lib/db', () => ({
  DB_PROVIDER: 'sqlite',
  db: {
    // 让 VACUUM INTO 分支失败，落到文件复制分支（测试无需真实 SQLite）
    $queryRawUnsafe: vi.fn().mockRejectedValue(new Error('no sqlite in test')),
  },
}))

describe('backup 端到端流程', () => {
  let root: string
  const originalRoot = process.env.TAGENT_DATA_ROOT
  const originalUrl = process.env.DATABASE_URL

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'tagent-backup-e2e-'))
    process.env.TAGENT_DATA_ROOT = root
    process.env.DATABASE_URL = 'file:./db/test.db'
    await fs.mkdir(path.join(root, 'prisma', 'db'), { recursive: true })
    await fs.mkdir(path.join(root, 'workspaces', 'agent-1'), { recursive: true })
    await fs.mkdir(path.join(root, 'upload', 'chat'), { recursive: true })
    await fs.writeFile(path.join(root, 'prisma', 'db', 'test.db'), 'DB-V1')
    await fs.writeFile(path.join(root, 'workspaces', 'agent-1', 'notes.md'), 'workspace-v1')
    await fs.writeFile(path.join(root, 'upload', 'chat', 'a.txt'), 'upload-v1')
  })

  afterEach(async () => {
    if (originalRoot === undefined) delete process.env.TAGENT_DATA_ROOT
    else process.env.TAGENT_DATA_ROOT = originalRoot
    if (originalUrl === undefined) delete process.env.DATABASE_URL
    else process.env.DATABASE_URL = originalUrl
    await fs.rm(root, { recursive: true, force: true }).catch(() => {})
    vi.clearAllMocks()
  })

  it('创建备份后破坏数据，恢复可还原数据库与目录', async () => {
    const { createBackup, listBackups, restoreBackup } = await import('@/lib/backup')

    // 1. 创建备份
    const created = await createBackup('v-test')
    expect(created.manifest.fileCount).toBe(3)
    expect(created.manifest.directories).toEqual(['workspaces', 'upload'])
    expect(created.size).toBeGreaterThan(0)

    const listed = await listBackups()
    expect(listed.map((b) => b.name)).toContain(created.name)
    expect(listed[0].manifest?.platformVersion).toBe('v-test')

    // 2. 破坏数据
    await fs.writeFile(path.join(root, 'prisma', 'db', 'test.db'), 'DB-CORRUPTED')
    await fs.writeFile(path.join(root, 'workspaces', 'agent-1', 'notes.md'), 'workspace-corrupted')
    await fs.writeFile(path.join(root, 'workspaces', 'agent-1', 'extra.md'), 'should-be-removed')
    await fs.rm(path.join(root, 'upload', 'chat', 'a.txt'))

    // 3. 恢复
    const result = await restoreBackup(created.name, 'v-test')
    expect(result.restoredFrom).toBe(created.name)
    expect(result.safetyBackup).not.toBe(created.name)

    // 4. 验证还原结果
    expect(await fs.readFile(path.join(root, 'prisma', 'db', 'test.db'), 'utf8')).toBe('DB-V1')
    expect(await fs.readFile(path.join(root, 'workspaces', 'agent-1', 'notes.md'), 'utf8')).toBe('workspace-v1')
    expect(await fs.readFile(path.join(root, 'upload', 'chat', 'a.txt'), 'utf8')).toBe('upload-v1')

    // 备份中不存在的文件应被清除，保证与备份一致
    await expect(fs.access(path.join(root, 'workspaces', 'agent-1', 'extra.md'))).rejects.toThrow()

    // 5. 恢复前自动生成了安全快照
    const afterRestore = await listBackups()
    expect(afterRestore.map((b) => b.name)).toContain(result.safetyBackup)
  })

  it('恢复不存在的备份时报错，且不改动现有数据', async () => {
    const { restoreBackup } = await import('@/lib/backup')
    await expect(
      restoreBackup('backup-20260101-120000-deadbeef.tar.gz', 'v-test')
    ).rejects.toThrow(/不存在/)
    expect(await fs.readFile(path.join(root, 'prisma', 'db', 'test.db'), 'utf8')).toBe('DB-V1')
  })

  it('拒绝非法备份文件名（防路径穿越）', async () => {
    const { restoreBackup, deleteBackup } = await import('@/lib/backup')
    await expect(restoreBackup('../../etc/passwd', 'v-test')).rejects.toThrow(/非法/)
    await expect(deleteBackup('../../etc/passwd')).rejects.toThrow(/非法/)
  })
})
