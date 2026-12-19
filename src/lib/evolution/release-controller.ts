import { db } from '@/lib/db'
import { applyEvolutionCandidateConfig, restoreEvolutionVersion } from '@/lib/agent-config'
import { parseEvolutionCandidateConfig } from '@/lib/evolution/types'
import type { EvolutionCandidateConfig, EvolutionGateDecision } from '@/lib/evolution/types'

function withReleaseNote(existing: string, key: string, text: string): string {
  const trimmed = text.trim().slice(0, 2000)
  try {
    const parsed = JSON.parse(existing) as unknown
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const next = { ...(parsed as Record<string, unknown>) }
      if (trimmed) next[key] = trimmed
      else delete next[key]
      return JSON.stringify(next)
    }
  } catch { /* non-JSON note keeps legacy text format */ }
  if (!trimmed) return existing
  return `${existing}${existing ? '\n' : ''}${key}: ${trimmed}`.slice(0, 4000)
}

export async function createEvolutionRelease(agentId: string, candidateId: string, decision: EvolutionGateDecision) {
  if (!decision.allowed) return null
  const candidate = await db.evolutionCandidate.findFirst({ where: { id: candidateId, run: { agentId }, status: 'passed' }, include: { run: true } })
  if (!candidate) return null
  const current = await db.agentVersion.findFirst({ where: { agentId }, orderBy: { version: 'desc' }, select: { version: true } })
  if ((current?.version || 0) !== candidate.run.baselineVersion) return null
  const existing = await db.evolutionRelease.findFirst({ where: { candidateId, status: { not: 'rejected' } } })
  if (existing) return existing
  return db.evolutionRelease.create({
    data: {
      agentId,
      candidateId,
      note: JSON.stringify({ decision, datasetVersion: candidate.run.datasetVersion, baselineVersion: candidate.run.baselineVersion }),
    },
  })
}

export async function approveEvolutionRelease(agentId: string, releaseId: string, approvedBy: string, note = '') {
  const release = await db.evolutionRelease.findFirst({ where: { id: releaseId, agentId, status: 'pending_approval' }, include: { candidate: { include: { run: true } } } })
  if (!release || release.candidate.status !== 'passed') return null
  try {
    const policy = JSON.parse(release.candidate.policyResult || '{}') as { allowed?: boolean }
    if (policy.allowed !== true) return null
  } catch { return null }
  let config: EvolutionCandidateConfig | null = null
  try {
    config = parseEvolutionCandidateConfig(JSON.parse(release.candidate.config))
  } catch { /* invalid config JSON is rejected below */ }
  if (!config) return null
  const current = await db.agentVersion.findFirst({ where: { agentId }, orderBy: { version: 'desc' }, select: { version: true } })
  if ((current?.version || 0) !== release.candidate.run.baselineVersion) {
    await db.evolutionCandidate.updateMany({ where: { id: release.candidate.id, status: 'passed' }, data: { status: 'stale' } })
    await db.evolutionRelease.updateMany({ where: { id: release.id, status: 'pending_approval' }, data: { status: 'rejected', approvedBy, note: withReleaseNote(release.note || '', 'rejectionNote', '基线版本已变化，发布前需重新评测') } })
    return null
  }
  const claimed = await db.evolutionRelease.updateMany({ where: { id: release.id, status: 'pending_approval' }, data: { status: 'approved', approvedBy } })
  if (claimed.count !== 1) return null
  try {
    const version = await applyEvolutionCandidateConfig(agentId, config, `RSI 审批发布：${release.candidate.changeSummary}`)
    const clearedNote = withReleaseNote(release.note || '', 'publishError', '')
    return await db.evolutionRelease.update({ where: { id: release.id }, data: { status: 'published', publishedVersion: version, note: withReleaseNote(clearedNote, 'approvalNote', note) } })
  } catch (error) {
    await db.evolutionRelease.updateMany({
      where: { id: release.id, status: 'approved' },
      data: {
        status: 'pending_approval',
        note: withReleaseNote(release.note || '', 'publishError', `发布失败，可重试：${(error as Error).message.slice(0, 1000)}`),
      },
    })
    throw error
  }
}

export async function rejectEvolutionRelease(agentId: string, releaseId: string, approvedBy: string, note = '') {
  const release = await db.evolutionRelease.findFirst({ where: { id: releaseId, agentId, status: 'pending_approval' }, select: { note: true } })
  if (!release) return false
  const result = await db.evolutionRelease.updateMany({ where: { id: releaseId, agentId, status: 'pending_approval' }, data: { status: 'rejected', approvedBy, note: withReleaseNote(release.note || '', 'rejectionNote', note) } })
  return result.count === 1
}

export async function rollbackEvolutionRelease(agentId: string, version: number, note: string, actor = '') {
  const auditNote = actor ? `${note}（操作人：${actor}）` : note
  const restored = await restoreEvolutionVersion(agentId, version, auditNote)
  if (restored) await db.evolutionRelease.updateMany({ where: { agentId, status: 'published', publishedVersion: { gt: version } }, data: { status: 'rolled_back' } })
  return restored
}
