import { db } from '@/lib/db'
import { getMemoryUtility } from '@/lib/memory-learning'

export async function autoPromote(agentId: string, threshold = 5) {
  const [accessCandidates, helpfulCandidates] = await Promise.all([
    db.memory.findMany({
      where: { agentId, accessCount: { gte: threshold }, type: { not: 'short_term' } },
      orderBy: { accessCount: 'desc' },
      take: 10,
    }),
    db.memory.findMany({
      where: { agentId, helpfulCredits: { gte: 1 }, importance: { lt: 0.8 }, type: { not: 'short_term' } },
      orderBy: { helpfulCredits: 'desc' },
      take: 10,
    }),
  ])
  const candidates = [...helpfulCandidates, ...accessCandidates]
  const uniqueCandidates = [...new Map(candidates.map((memory) => [memory.id, memory])).values()].slice(0, 10)
  const eligible = uniqueCandidates.filter((mem) => {
    if (mem.importance >= 0.8) return false
    const totalHarmful = mem.harmfulCredits || 0
    return !(totalHarmful >= 0.5 && getMemoryUtility(mem) < 0.35)
  })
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
  const eligible = candidates.filter((mem) => {
    const helpful = mem.helpfulCredits || 0
    return !(helpful >= 0.5 && getMemoryUtility(mem) >= 0.6)
  })
  await Promise.all(
    eligible.map((mem) =>
      db.memory.update({ where: { id: mem.id }, data: { importance: Math.max(0, mem.importance - 0.1) } })
    )
  )
  const demoted = eligible.map((mem) => mem.id)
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
  const eligible = candidates.filter((mem) => {
    const helpful = mem.helpfulCredits || 0
    return !(helpful >= 0.5 && getMemoryUtility(mem) >= 0.55)
  })
  await Promise.all(eligible.map((mem) => db.memory.delete({ where: { id: mem.id } })))
  const forgotten = eligible.map((mem) => mem.id)
  if (forgotten.length > 0) {
    await db.memoryRebalanceLog.create({ data: { agentId, action: 'forget', memoryIds: JSON.stringify(forgotten), fromTier: 'cold', toTier: '', reason: `Last accessed > ${forgetDays} days ago and importance < 0.3` } })
  }
  return forgotten
}

export async function recordCorrection(agentId: string, correctionText: string, traceId?: string) {
  const content = correctionText.trim().slice(0, 1000)
  if (traceId) {
    const existing = await db.memory.findFirst({
      where: { agentId, sourceId: traceId, category: 'user_preference' },
      select: { id: true },
    })
    if (existing) {
      await db.memory.updateMany({
        where: { id: existing.id, agentId },
        data: {
          content,
          summary: `User correction: ${content.slice(0, 80)}`,
          importance: 0.9,
          tags: 'correction,high_priority,explicit_feedback',
        },
      })
      return existing
    }
  }
  return db.memory.create({
    data: {
      agentId, type: 'long_term', category: 'user_preference',
      content, summary: `User correction: ${content.slice(0, 80)}`,
      importance: 0.9, source: 'conversation', tags: 'correction,high_priority',
      ...(traceId ? { sourceId: traceId } : {}),
    },
  })
}

export async function getMemoryTierStats(agentId: string) {
  const all = await db.memory.findMany({
    where: { agentId },
    select: { importance: true, accessCount: true, helpfulCredits: true, harmfulCredits: true },
  })
  const hot = all.filter((m) => m.importance >= 0.7)
  const cold = all.filter((m) => m.importance < 0.3)
  const warm = all.filter((m) => m.importance >= 0.3 && m.importance < 0.7)
  const helpfulCredits = all.reduce((sum, memory) => sum + (memory.helpfulCredits || 0), 0)
  const harmfulCredits = all.reduce((sum, memory) => sum + (memory.harmfulCredits || 0), 0)
  const learnedMemories = all.filter((memory) => (memory.helpfulCredits || 0) + (memory.harmfulCredits || 0) > 0).length
  return {
    hot: hot.length,
    warm: warm.length,
    cold: cold.length,
    total: all.length,
    learnedMemories,
    helpfulCredits: Math.round(helpfulCredits * 1000) / 1000,
    harmfulCredits: Math.round(harmfulCredits * 1000) / 1000,
  }
}

export async function rebalanceMemories(agentId: string, config?: { promotionThreshold?: number; demotionDays?: number; forgetDays?: number }) {
  const [promoted, demoted, forgotten] = await Promise.all([
    autoPromote(agentId, config?.promotionThreshold),
    autoDemote(agentId, config?.demotionDays),
    autoForget(agentId, config?.forgetDays),
  ])
  return { promoted: promoted.length, demoted: demoted.length, forgotten: forgotten.length }
}
