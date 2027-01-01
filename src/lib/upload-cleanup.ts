// ====================================================
// 上传目录清理
//
// /api/chat/upload 把用户上传的文件写到 upload/chat/，此前没有任何清理机制：
// 文件只会不断累积，长期运行的实例最终会被上传文件占满磁盘。
//
// 策略（两条同时生效，先删最旧的）：
// 1. 保留期：超过 UPLOAD_RETENTION_DAYS（默认 30 天）的文件直接删除
// 2. 容量上限：目录总大小超过 UPLOAD_MAX_TOTAL_BYTES（默认 512MB）时，
//    按修改时间从旧到新删除，直到回落到上限以内
// ====================================================

import { readdir, stat, unlink } from 'fs/promises'
import path from 'path'
import { createNamedLogger } from '@/lib/logger'

const logger = createNamedLogger('upload-cleanup')

/** 文件保留天数，可用环境变量覆盖 */
function retentionDays(): number {
  const raw = Number.parseInt(process.env.UPLOAD_RETENTION_DAYS || '', 10)
  if (Number.isFinite(raw) && raw > 0) return raw
  return 30
}

/** 上传目录总容量上限（字节），可用环境变量覆盖 */
function maxTotalBytes(): number {
  const raw = Number.parseInt(process.env.UPLOAD_MAX_TOTAL_MB || '', 10)
  if (Number.isFinite(raw) && raw > 0) return raw * 1024 * 1024
  return 512 * 1024 * 1024
}

export interface UploadCleanupResult {
  /** 删除的文件数 */
  deleted: number
  /** 释放的字节数 */
  freedBytes: number
  /** 清理后目录内剩余文件数 */
  remaining: number
  /** 清理后目录总大小（字节） */
  remainingBytes: number
}

interface FileInfo {
  path: string
  size: number
  mtimeMs: number
}

/**
 * 清理 upload/chat 目录。
 * 目录不存在时返回空结果，不抛异常。
 */
export async function cleanupUploadDirectory(
  uploadDir: string = path.join(process.cwd(), 'upload', 'chat'),
  now: number = Date.now()
): Promise<UploadCleanupResult> {
  const empty: UploadCleanupResult = { deleted: 0, freedBytes: 0, remaining: 0, remainingBytes: 0 }

  let entries: string[]
  try {
    entries = await readdir(uploadDir)
  } catch {
    return empty
  }

  const files: FileInfo[] = []
  for (const entry of entries) {
    const fullPath = path.join(uploadDir, entry)
    try {
      const info = await stat(fullPath)
      if (!info.isFile()) continue
      files.push({ path: fullPath, size: info.size, mtimeMs: info.mtimeMs })
    } catch {
      // 文件可能在读取期间被删除，忽略
    }
  }

  const cutoff = now - retentionDays() * 24 * 60 * 60 * 1000
  const toDelete = new Set<string>()
  let totalBytes = files.reduce((sum, file) => sum + file.size, 0)

  // 1. 超过保留期
  for (const file of files) {
    if (file.mtimeMs < cutoff) toDelete.add(file.path)
  }

  // 2. 超出容量上限：按 mtime 从旧到新继续删
  const limit = maxTotalBytes()
  if (totalBytes > limit) {
    const byAge = [...files].sort((a, b) => a.mtimeMs - b.mtimeMs)
    for (const file of byAge) {
      if (totalBytes <= limit) break
      if (toDelete.has(file.path)) continue
      toDelete.add(file.path)
      totalBytes -= file.size
    }
  }

  let deleted = 0
  let freedBytes = 0
  for (const filePath of toDelete) {
    const file = files.find((f) => f.path === filePath)
    try {
      await unlink(filePath)
      deleted += 1
      freedBytes += file?.size ?? 0
    } catch {
      // 并发删除或权限问题，跳过
    }
  }

  const remaining = files.length - deleted
  const remainingBytes = files.reduce((sum, file) => sum + file.size, 0) - freedBytes

  if (deleted > 0) {
    logger.info('上传目录清理完成', { deleted, freedBytes, remaining, remainingBytes })
  }
  return { deleted, freedBytes, remaining, remainingBytes }
}
