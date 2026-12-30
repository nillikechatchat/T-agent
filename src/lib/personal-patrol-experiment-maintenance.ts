import { db } from '@/lib/db'
import {
  discardInboxPatrolExperiment,
  getInboxPatrolExperiments,
} from '@/lib/personal-inbox-patrol'
import { buildPersonalInsights } from '@/lib/personal-insights'
import { inboxPatrolExperimentElapsedDays } from '@/lib/personal-patrol-policy'

export interface PatrolExperimentMaintenanceResult {
  agents: number
  expired: number
  discarded: number
}

export async function reconcileExpiredPatrolExperiments(
  now = new Date()
): Promise<PatrolExperimentMaintenanceResult> {
  const agents = await db.agent.findMany({
    where: { type: 'personal', status: 'active' },
    select: { id: true },
    take: 200,
  }).catch(() => [] as Array<{ id: string }>) as Array<{ id: string }>
  let expired = 0
  let discarded = 0
  for (const agent of agents) {
    try {
      const experiments = await getInboxPatrolExperiments(agent.id)
      const running = experiments.find((experiment) => experiment.status === 'running')
      if (!running) continue
      if (inboxPatrolExperimentElapsedDays(running.startedAt, now) < running.maxDurationDays) {
        continue
      }
      expired += 1
      const insights = await buildPersonalInsights(agent.id, { now, windowDays: 14 })
      const active = insights.patrol.experiment?.active
      if (!active || active.experiment.id !== running.id) continue
      if (
        active.evaluation.decision !== 'discard'
        || active.evaluation.reasonCode !== 'max_duration_reached'
      ) continue
      const result = await discardInboxPatrolExperiment(agent.id, running.id, {
        reasonCode: 'max_duration_reached',
        confidence: active.evaluation.confidence,
        now,
        evaluation: active.evaluation,
      })
      if (result.ok) discarded += 1
    } catch {
      // 单个智能体的实验维护失败不影响其他智能体
    }
  }
  return { agents: agents.length, expired, discarded }
}
