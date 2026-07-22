import { db } from '@/lib/db'
import { applyEvolutionCandidateConfig, restoreEvolutionVersion } from '@/lib/agent-config'
import { parseEvolutionCandidateConfig } from '@/lib/evolution/types'

export async function createEvolutionRelease(agentId: string, candidateId: string) {
  const candidate = await db.evolutionCandidate.findFirst({ where: { id: candidateId, run: { agentId }, status: 'passed' } })
  if (!candidate) return null
  return db.evolutionRelease.create({ data: { agentId, candidateId } })
}

export async function approveEvolutionRelease(agentId: string, releaseId: string, approvedBy: string) {
  const release = await db.evolutionRelease.findFirst({ where: { id: releaseId, agentId, status: 'pending_approval' }, include: { candidate: true } })
  if (!release) return null
  const config = parseEvolutionCandidateConfig(JSON.parse(release.candidate.config))
  if (!config) return null
  const version = await applyEvolutionCandidateConfig(agentId, config, `进化发布：${release.candidate.changeSummary}`)
  return db.evolutionRelease.update({ where: { id: release.id }, data: { status: 'published', approvedBy, publishedVersion: version } })
}

export async function rejectEvolutionRelease(agentId: string, releaseId: string, approvedBy: string, note = '') {
  return db.evolutionRelease.updateMany({ where: { id: releaseId, agentId, status: 'pending_approval' }, data: { status: 'rejected', approvedBy, note } })
}

export async function rollbackEvolutionRelease(agentId: string, version: number, note: string) {
  const restored = await restoreEvolutionVersion(agentId, version, note)
  return restored
}
