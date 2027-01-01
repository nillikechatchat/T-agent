import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtemp, mkdir, readdir, rm, utimes, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { cleanupUploadDirectory } from '@/lib/upload-cleanup'

describe('上传目录清理', () => {
  let dir = ''

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'tagent-upload-'))
  })

  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true })
  })

  async function makeFile(name: string, sizeBytes: number, ageDays: number) {
    const filePath = join(dir, name)
    await writeFile(filePath, 'x'.repeat(sizeBytes))
    const time = new Date(Date.now() - ageDays * 24 * 60 * 60 * 1000)
    await utimes(filePath, time, time)
    return filePath
  }

  it('目录不存在时返回空结果而不抛异常', async () => {
    const result = await cleanupUploadDirectory(join(dir, 'not-exists'))
    expect(result).toEqual({ deleted: 0, freedBytes: 0, remaining: 0, remainingBytes: 0 })
  })

  it('删除超过保留期的文件，保留较新的文件', async () => {
    await makeFile('old.txt', 10, 40)
    await makeFile('fresh.txt', 10, 1)

    const result = await cleanupUploadDirectory(dir)

    expect(result.deleted).toBe(1)
    expect(result.remaining).toBe(1)
    const left = await readdir(dir)
    expect(left).toEqual(['fresh.txt'])
  })

  it('超过容量上限时从最旧的文件开始删除', async () => {
    // 每个 1MB，共 3 个；把上限压到 1MB 后应只留最新那个
    const oneMb = 1024 * 1024
    await makeFile('oldest.bin', oneMb, 2)
    await makeFile('middle.bin', oneMb, 1)
    await makeFile('newest.bin', oneMb, 0)
    process.env.UPLOAD_MAX_TOTAL_MB = '1'

    const result = await cleanupUploadDirectory(dir)
    delete process.env.UPLOAD_MAX_TOTAL_MB

    expect(result.deleted).toBe(2)
    expect(result.remaining).toBe(1)
    const left = await readdir(dir)
    expect(left).toEqual(['newest.bin'])
  })

  it('未超限且未过期时不删除任何文件', async () => {
    await makeFile('a.txt', 10, 1)
    await makeFile('b.txt', 10, 2)

    const result = await cleanupUploadDirectory(dir)

    expect(result.deleted).toBe(0)
    expect(result.remaining).toBe(2)
    expect((await readdir(dir)).length).toBe(2)
  })

  it('忽略子目录，只清理文件', async () => {
    await mkdir(join(dir, 'nested'))
    await makeFile('old.txt', 10, 40)

    const result = await cleanupUploadDirectory(dir)

    expect(result.deleted).toBe(1)
    const left = await readdir(dir)
    expect(left).toContain('nested')
  })
})
