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
  return (await db.memoryBlock.upsert({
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
}

export async function deleteMemoryBlock(agentId: string, label: string): Promise<boolean> {
  const result = await db.memoryBlock.deleteMany({
    where: { agentId, label },
  })
  return result.count > 0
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
