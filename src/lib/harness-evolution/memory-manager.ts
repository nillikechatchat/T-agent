import { db } from '@/lib/db'
import type { MemoryTier } from '@/lib/harness-evolution/types'

export async function autoPromote(agentId: string, threshold = 5) {
  const candidates = await db.memory.findMany({
    where: { agentId, accessCount: { gte: threshold }, type: { not: 'short_term' } },
    orderBy: { accessCount: 'desc' },
    take: 10,
  })
  const eligible = candidates.filter((mem) => mem.importance < 0.8)
  await Promise.all(
    eligible.map((mem) =>
      db.memory.update({ where: { id: mem.id }, data: { importance: Math.min(1, mem.importance + 0.1) } })
    )
  )
  const promoted = eligible.map((mem) => mem.id)
  if (promoted.length > 0) {
    await db.memoryRebalanceLog.create({ data: { agentId, action: 'promote', memoryIds: JSON.stringify(promoted), fromTier: 'warm', toTier: 'hot', reason: `Access count >= ${threshold}` } })
  }
  return promoted
}

export async function autoDemote(agentId: string, demotionDays = 30) {
  const cutoff = new Date(Date.now() - demotionDays * 86_400_000)
  const candidates = await db.memory.findMany({
    where: { agentId, lastAccessed: { lt: cutoff }, importance: { lt: 0.5 } },
    orderBy: { lastAccessed: 'asc' },
    take: 10,
  })
  await Promise.all(
    candidates.map((mem) =>
      db.memory.update({ where: { id: mem.id }, data: { importance: Math.max(0, mem.importance - 0.1) } })
    )
  )
  const demoted = candidates.map((mem) => mem.id)
  if (demoted.length > 0) {
    await db.memoryRebalanceLog.create({ data: { agentId, action: 'demote', memoryIds: JSON.stringify(demoted), fromTier: 'hot', toTier: 'warm', reason: `Last accessed > ${demotionDays} days ago` } })
  }
  return demoted
}

export async function autoForget(agentId: string, forgetDays = 90) {
  const cutoff = new Date(Date.now() - forgetDays * 86_400_000)
  const candidates = await db.memory.findMany({
    where: { agentId, lastAccessed: { lt: cutoff }, importance: { lt: 0.3 }, consolidated: false },
    orderBy: { importance: 'asc' },
    take: 10,
  })
  await Promise.all(candidates.map((mem) => db.memory.delete({ where: { id: mem.id } })))
  const forgotten = candidates.map((mem) => mem.id)
  if (forgotten.length > 0) {
    await db.memoryRebalanceLog.create({ data: { agentId, action: 'forget', memoryIds: JSON.stringify(forgotten), fromTier: 'cold', toTier: '', reason: `Last accessed > ${forgetDays} days ago and importance < 0.3` } })
  }
  return forgotten
}

export async function recordCorrection(agentId: string, correctionText: string) {
  return db.memory.create({
    data: {
      agentId, type: 'long_term', category: 'user_preference',
      content: correctionText, summary: `User correction: ${correctionText.slice(0, 80)}`,
      importance: 0.9, source: 'conversation', tags: 'correction,high_priority',
    },
  })
}

export async function getMemoryTierStats(agentId: string) {
  const all = await db.memory.findMany({ where: { agentId }, select: { importance: true, accessCount: true } })
  const hot = all.filter((m) => m.importance >= 0.7)
  const cold = all.filter((m) => m.importance < 0.3)
  const warm = all.filter((m) => m.importance >= 0.3 && m.importance < 0.7)
  return { hot: hot.length, warm: warm.length, cold: cold.length, total: all.length }
}

export async function rebalanceMemories(agentId: string, config?: { promotionThreshold?: number; demotionDays?: number; forgetDays?: number }) {
  const [promoted, demoted, forgotten] = await Promise.all([
    autoPromote(agentId, config?.promotionThreshold),
    autoDemote(agentId, config?.demotionDays),
    autoForget(agentId, config?.forgetDays),
  ])
  return { promoted: promoted.length, demoted: demoted.length, forgotten: forgotten.length }
}
