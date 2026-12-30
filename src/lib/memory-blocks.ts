// ====================================================
// Memory Blocks：常驻核心记忆块（Letta/MemGPT 风格）
// 将 agent 最关键的稳定上下文（人格、用户偏好、活跃项目）
// 维护为可编辑、可版本化的记忆块，并注入到稳定前缀（stablePrefix）
// 以保持 KV-cache 命中且避免被上下文压缩丢弃。
// ====================================================

import { db } from '@/lib/db'

export const DEFAULT_MEMORY_BLOCK_LABELS = ['persona', 'user_prefs', 'active_project'] as const
export const MAX_BLOCK_CHARS = 2_000

export interface MemoryBlockRecord {
  id: string
  agentId: string
  label: string
  content: string
  pinned: boolean
  version: number
  updatedBy: string
}

export async function getMemoryBlocks(agentId: string, pinnedOnly = false): Promise<MemoryBlockRecord[]> {
  if (!agentId) return []
  const rows = await db.memoryBlock.findMany({
    where: { agentId, ...(pinnedOnly ? { pinned: true } : {}) },
    orderBy: [{ pinned: 'desc' }, { updatedAt: 'desc' }],
  })
  return rows as MemoryBlockRecord[]
}

export async function getMemoryBlock(agentId: string, label: string): Promise<MemoryBlockRecord | null> {
  if (!agentId || !label) return null
  return (await db.memoryBlock.findUnique({
    where: { agentId_label: { agentId, label } },
  })) as MemoryBlockRecord | null
}

export async function upsertMemoryBlock(input: {
  agentId: string
  label: string
  content: string
  pinned?: boolean
  updatedBy?: string
}): Promise<MemoryBlockRecord> {
  const label = input.label.trim().slice(0, 64)
  if (!label) throw new Error('label 不能为空')
  const content = input.content.slice(0, MAX_BLOCK_CHARS)
  const before = await getMemoryBlock(input.agentId, label)
  const block = (await db.memoryBlock.upsert({
    where: { agentId_label: { agentId: input.agentId, label } },
    create: {
      agentId: input.agentId,
      label,
      content,
      pinned: input.pinned ?? true,
      updatedBy: input.updatedBy || '',
    },
    update: {
      content,
      pinned: input.pinned ?? true,
      updatedBy: input.updatedBy || '',
      version: { increment: 1 },
    },
  })) as MemoryBlockRecord
  await db.memoryBlockRevision.create({
    data: {
      agentId: input.agentId,
      label,
      action: before ? 'update' : 'create',
      contentBefore: before?.content || '',
      contentAfter: block.content,
      version: block.version,
      changedBy: input.updatedBy || '',
    },
  })
  return block
}

export async function deleteMemoryBlock(agentId: string, label: string): Promise<boolean> {
  const before = await getMemoryBlock(agentId, label)
  const result = await db.memoryBlock.deleteMany({
    where: { agentId, label },
  })
  if (result.count > 0 && before) {
    await db.memoryBlockRevision.create({
      data: {
        agentId,
        label,
        action: 'delete',
        contentBefore: before.content,
        contentAfter: '',
        version: before.version,
      },
    })
  }
  return result.count > 0
}

export async function listMemoryBlockRevisions(agentId: string, limit = 100) {
  return db.memoryBlockRevision.findMany({
    where: { agentId },
    orderBy: { createdAt: 'desc' },
    take: Math.min(500, Math.max(1, Math.floor(limit))),
  })
}

/**
 * 将某个记忆块恢复到指定版本之前的内容。
 * 通过重新写入旧内容并追加一条新的审计记录完成，不删除历史，便于再次回滚。
 */
export async function restoreMemoryBlockRevision(
  agentId: string,
  revisionId: string,
  updatedBy = ''
): Promise<MemoryBlockRecord | null> {
  const revision = await db.memoryBlockRevision.findFirst({
    where: { id: revisionId, agentId },
  })
  if (!revision) return null
  const targetContent = revision.contentBefore
  if (revision.action === 'create' && !revision.contentBefore) {
    await deleteMemoryBlock(agentId, revision.label)
    return null
  }
  return upsertMemoryBlock({
    agentId,
    label: revision.label,
    content: targetContent,
    updatedBy,
  })
}

/** 将常驻记忆块渲染为稳定前缀片段，供 Context Compiler 注入 */
export async function buildMemoryBlockContext(agentId: string): Promise<string> {
  const blocks = await getMemoryBlocks(agentId, true)
  if (blocks.length === 0) return ''
  const lines = ['## 常驻核心记忆（始终有效，优先级高于临时记忆）']
  for (const block of blocks) {
    lines.push(`### [${block.label}] v${block.version}`, block.content || '（空）')
  }
  return lines.join('\n')
}
