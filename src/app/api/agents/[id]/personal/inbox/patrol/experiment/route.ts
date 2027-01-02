import { NextRequest, NextResponse } from 'next/server'
import { requireAgentAccess, requireAgentWriteAccess } from '@/lib/agent-access'
import {
  adoptInboxPatrolExperiment,
  discardInboxPatrolExperiment,
  getInboxPatrolPolicy,
  startInboxPatrolExperiment,
  startInboxPatrolExperimentSeries,
} from '@/lib/personal-inbox-patrol'
import {
  INBOX_PATROL_EXPERIMENT_MAX_CANDIDATES,
  INBOX_PATROL_EXPERIMENT_MIN_CANDIDATES,
  buildInboxPatrolExperimentCandidatePatches,
  buildInboxPatrolPolicyCandidate,
  buildInboxPatrolPolicyPatch,
  inboxPatrolRecommendationConfidence,
  type InboxPatrolPolicyPatch,
} from '@/lib/personal-patrol-policy'
import { buildPersonalInsights } from '@/lib/personal-insights'
import { requireSession } from '@/lib/session-guard'
import { readPersonalJsonBody } from '@/lib/personal-json-body'

export const dynamic = 'force-dynamic'

const START_FAILURE_STATUS: Record<
  | 'owner_unavailable'
  | 'policy_disabled'
  | 'candidate_unchanged'
  | 'candidate_duplicate'
  | 'candidate_count_invalid'
  | 'experiment_already_running',
  number
> = {
  owner_unavailable: 503,
  policy_disabled: 409,
  candidate_unchanged: 409,
  candidate_duplicate: 409,
  candidate_count_invalid: 400,
  experiment_already_running: 409,
}

function isPolicyPatch(value: unknown): value is InboxPatrolPolicyPatch {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return typeof record.minPriority === 'string'
    && typeof record.autoArchive === 'boolean'
    && typeof record.autoTask === 'boolean'
    && typeof record.archiveMinPriority === 'string'
    && typeof record.taskMinPriority === 'string'
    && Boolean(record.sourceMinPriority)
    && typeof record.sourceMinPriority === 'object'
    && !Array.isArray(record.sourceMinPriority)
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentAccess(id, session)) {
    return NextResponse.json({ error: '未找到' }, { status: 404 })
  }
  const insights = await buildPersonalInsights(id, { windowDays: 14 })
  return NextResponse.json({
    policyVersion: insights.patrol.policyVersion,
    experiment: insights.patrol.experiment ?? { active: null, history: [] },
  })
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentWriteAccess(id, session)) {
    return NextResponse.json({ error: '无权操作该智能体' }, { status: 403 })
  }
  const parsed = await readPersonalJsonBody(req)
  if (!parsed.ok) return parsed.response
  const body = parsed.body as Record<string, unknown>
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: '请求体必须是 JSON 对象' }, { status: 400 })
  }
  const action = body.action
  if (action === 'start') {
    const insights = await buildPersonalInsights(id, { windowDays: 14 })
    if (insights.patrol.experiment?.active) {
      return NextResponse.json({ error: '当前已有运行中的巡检策略实验' }, { status: 409 })
    }
    const currentPolicy = await getInboxPatrolPolicy(id)
    if (!currentPolicy.enabled) {
      return NextResponse.json({ error: '请先开启巡检自动应用策略' }, { status: 409 })
    }
    let patch: InboxPatrolPolicyPatch
    if (body.policyPatch !== undefined) {
      if (!isPolicyPatch(body.policyPatch)) {
        return NextResponse.json({ error: '候选策略阈值无效' }, { status: 400 })
      }
      patch = body.policyPatch
    } else {
      const recommendation = insights.patrol.recommendation
      if (inboxPatrolRecommendationConfidence(recommendation) < 45) {
        return NextResponse.json({ error: '数据建议置信度不足，暂不启动实验' }, { status: 409 })
      }
      patch = buildInboxPatrolPolicyPatch(recommendation)
    }
    const maxDurationDays = body.maxDurationDays === undefined
      ? undefined
      : Number(body.maxDurationDays)
    if (maxDurationDays !== undefined && !Number.isFinite(maxDurationDays)) {
      return NextResponse.json({ error: '实验最长运行天数无效' }, { status: 400 })
    }
    let candidatePolicies: ReturnType<typeof buildInboxPatrolPolicyCandidate>[] | null = null
    if (body.candidatePatches !== undefined) {
      if (
        !Array.isArray(body.candidatePatches)
        || body.candidatePatches.length < INBOX_PATROL_EXPERIMENT_MIN_CANDIDATES
        || body.candidatePatches.length > INBOX_PATROL_EXPERIMENT_MAX_CANDIDATES
        || !body.candidatePatches.every(isPolicyPatch)
      ) {
        return NextResponse.json({ error: '多候选实验需要 2–4 个有效候选策略' }, { status: 400 })
      }
      candidatePolicies = body.candidatePatches.map((candidatePatch) => (
        buildInboxPatrolPolicyCandidate(currentPolicy, candidatePatch)
      ))
    } else if (body.mode === 'series') {
      const candidatePatches = buildInboxPatrolExperimentCandidatePatches(
        currentPolicy,
        patch
      )
      if (candidatePatches.length >= INBOX_PATROL_EXPERIMENT_MIN_CANDIDATES) {
        candidatePolicies = candidatePatches.map((candidatePatch) => (
          buildInboxPatrolPolicyCandidate(currentPolicy, candidatePatch)
        ))
      }
    }
    const started = candidatePolicies
      ? await startInboxPatrolExperimentSeries(id, candidatePolicies, { maxDurationDays })
      : await startInboxPatrolExperiment(
          id,
          buildInboxPatrolPolicyCandidate(currentPolicy, patch),
          { maxDurationDays }
        )
    if (!started.ok) {
      return NextResponse.json(
        { error: started.reason, code: started.reason },
        { status: START_FAILURE_STATUS[started.reason] }
      )
    }
    return NextResponse.json({ experiment: started.experiment }, { status: 201 })
  }
  if (action === 'adopt' || action === 'discard') {
    const experimentId = typeof body.experimentId === 'string' ? body.experimentId.trim() : ''
    if (!experimentId) {
      return NextResponse.json({ error: '缺少实验标识' }, { status: 400 })
    }
    const insights = await buildPersonalInsights(id, { windowDays: 14 })
    const active = insights.patrol.experiment?.active
    if (!active || active.experiment.id !== experimentId) {
      return NextResponse.json({ error: '巡检策略实验不存在或已结束' }, { status: 404 })
    }
    if (action === 'adopt') {
      if (active.evaluation.decision !== 'adopt') {
        return NextResponse.json({ error: 'A/B 实验尚未达到采纳条件' }, { status: 409 })
      }
      const recommendedCandidateId = active.evaluation.series?.recommendedCandidateId ?? ''
      const requestedCandidateId = typeof body.candidateId === 'string'
        ? body.candidateId.trim()
        : ''
      if (
        recommendedCandidateId
        && requestedCandidateId
        && requestedCandidateId !== recommendedCandidateId
      ) {
        return NextResponse.json(
          { error: '只能采纳实验评估推荐的候选策略' },
          { status: 409 }
        )
      }
      const adopted = await adoptInboxPatrolExperiment(id, experimentId, {
        reasonCode: active.evaluation.reasonCode,
        confidence: active.evaluation.confidence,
        ...(recommendedCandidateId ? { candidateId: recommendedCandidateId } : {}),
        evaluation: active.evaluation,
      })
      if (!adopted.ok) {
        return NextResponse.json(
          { error: adopted.reason, code: adopted.reason },
          { status: adopted.reason === 'experiment_not_found' ? 404 : 409 }
        )
      }
      return NextResponse.json({
        experiment: adopted.experiment,
        policy: adopted.policy,
      })
    }
    const discarded = await discardInboxPatrolExperiment(id, experimentId, {
      reasonCode: active.evaluation.decision === 'discard'
        ? active.evaluation.reasonCode
        : 'manual_stop',
      confidence: active.evaluation.confidence,
      evaluation: active.evaluation,
    })
    if (!discarded.ok) {
      return NextResponse.json(
        { error: discarded.reason, code: discarded.reason },
        { status: discarded.reason === 'experiment_not_found' ? 404 : 409 }
      )
    }
    return NextResponse.json({ experiment: discarded.experiment })
  }
  return NextResponse.json({ error: 'action 只支持 start、adopt 或 discard' }, { status: 400 })
}
