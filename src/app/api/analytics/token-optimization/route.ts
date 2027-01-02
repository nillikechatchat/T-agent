import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { validateTokenPolicy, type TokenOptimizationScope } from '@/lib/token-optimization'
import { readJsonBody } from '@/lib/json-body'

const MAX_BODY_BYTES = 64 * 1024

export const dynamic = 'force-dynamic'

const SCOPES: TokenOptimizationScope[] = ['chat', 'group-chat', 'workflow', 'subagent', 'default']
const POLICY_FIELDS = [
  'inputBudget',
  'outputBudget',
  'historyBudget',
  'retrievalBudget',
  'skillBudget',
  'toolBudget',
  'fallbackInputBudget',
  'fallbackOutputBudget',
] as const

type PolicyInput = {
  id?: string
  agentId?: string | null
  scope: TokenOptimizationScope
  inputBudget: number
  outputBudget: number
  historyBudget: number
  retrievalBudget: number
  skillBudget: number
  toolBudget: number
  fallbackInputBudget: number
  fallbackOutputBudget: number
  enabled?: boolean
}

function isScope(value: unknown): value is TokenOptimizationScope {
  return typeof value === 'string' && SCOPES.includes(value as TokenOptimizationScope)
}

function validatePolicyInput(value: unknown): { data?: PolicyInput; errors?: string[] } {
  if (!value || typeof value !== 'object') return { errors: ['策略数据必须是对象'] }
  const input = value as Record<string, unknown>
  const data: PolicyInput = {
    id: typeof input.id === 'string' ? input.id : undefined,
    agentId: typeof input.agentId === 'string' ? input.agentId : input.agentId === null ? null : undefined,
    scope: input.scope as TokenOptimizationScope,
    inputBudget: input.inputBudget as number,
    outputBudget: input.outputBudget as number,
    historyBudget: input.historyBudget as number,
    retrievalBudget: input.retrievalBudget as number,
    skillBudget: input.skillBudget as number,
    toolBudget: input.toolBudget as number,
    fallbackInputBudget: input.fallbackInputBudget as number,
    fallbackOutputBudget: input.fallbackOutputBudget as number,
    enabled: typeof input.enabled === 'boolean' ? input.enabled : true,
  }
  const errors = [
    ...(isScope(data.scope) ? [] : ['scope 必须是受支持的任务类别']),
    ...POLICY_FIELDS.filter((field) => !Number.isInteger(data[field]) || data[field] < 1).map((field) => `${field} 必须是正整数`),
    ...validateTokenPolicy({ ...data, version: 1 }),
  ]
  return errors.length ? { errors: [...new Set(errors)] } : { data }
}

export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const { searchParams } = new URL(req.url)
  const requestedAgentId = searchParams.get('agentId') || undefined
  if (session.role !== 'admin' && requestedAgentId) {
    const agent = await db.agent.findUnique({ where: { id: requestedAgentId }, select: { createdBy: true } })
    if (!agent || agent.createdBy !== session.userId) {
      return NextResponse.json({ error: '智能体不存在或无权访问' }, { status: 404 })
    }
  }

  const scope = searchParams.get('scope')
  if (scope && !isScope(scope)) return NextResponse.json({ error: 'scope 不受支持' }, { status: 400 })

  const visibleAgentFilter = session.role === 'admin'
    ? requestedAgentId ? { agentId: requestedAgentId } : {}
    : requestedAgentId
      ? { agentId: requestedAgentId }
      : { agent: { createdBy: session.userId } }
  const where = { ...visibleAgentFilter, ...(scope ? { scope } : {}) }

  const [runs, policies] = await Promise.all([
    db.tokenOptimizationRun.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 500,
      select: {
        agentId: true,
        scope: true,
        inputEstimated: true,
        inputActual: true,
        outputActual: true,
        savedTokens: true,
        fallbackUsed: true,
        qualityStatus: true,
      },
    }),
    db.tokenOptimizationPolicy.findMany({
      where: session.role === 'admin'
        ? requestedAgentId ? { agentId: requestedAgentId } : {}
        : requestedAgentId
          ? { agentId: requestedAgentId }
          : { agent: { createdBy: session.userId } },
      orderBy: { updatedAt: 'desc' },
    }),
  ])

  const aggregate = (records: typeof runs) => {
    const requestCount = records.length
    const inputTokens = records.reduce((total, run) => total + (run.inputActual ?? run.inputEstimated), 0)
    const outputTokens = records.reduce((total, run) => total + (run.outputActual ?? 0), 0)
    const savedTokens = records.reduce((total, run) => total + (run.savedTokens ?? 0), 0)
    const fallbackCount = records.filter((run) => run.fallbackUsed).length
    const qualityPass = records.filter((run) => run.qualityStatus === 'PASS').length
    const qualityFail = records.filter((run) => run.qualityStatus === 'FAIL').length
    const qualityEvaluated = qualityPass + qualityFail
    return {
      requestCount,
      inputTokens,
      outputTokens,
      savedTokens,
      savingsRate: inputTokens + savedTokens ? Math.round((savedTokens / (inputTokens + savedTokens)) * 1000) / 10 : 0,
      fallbackRate: requestCount ? Math.round((fallbackCount / requestCount) * 1000) / 10 : 0,
      quality: { pass: qualityPass, fail: qualityFail, pending: requestCount - qualityEvaluated, passRate: qualityEvaluated ? Math.round((qualityPass / qualityEvaluated) * 1000) / 10 : 0 },
    }
  }
  const scopes = SCOPES.map((item) => ({ scope: item, ...aggregate(runs.filter((run) => run.scope === item)) })).filter((item) => item.requestCount > 0)

  return NextResponse.json({ aggregate: aggregate(runs), scopes, policies })
}

export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') return NextResponse.json({ error: '需要管理员权限' }, { status: 403 })

  const parsed = await readJsonBody(req, MAX_BODY_BYTES)
  if (!parsed.ok) return parsed.response
  const result = validatePolicyInput(parsed.body)
  if (!result.data) return NextResponse.json({ error: '策略校验失败', details: result.errors }, { status: 400 })

  const policy = result.data
  if (policy.agentId) {
    const agent = await db.agent.findUnique({ where: { id: policy.agentId }, select: { id: true } })
    if (!agent) return NextResponse.json({ error: '智能体不存在' }, { status: 404 })
  }

  const data = {
    agentId: policy.agentId ?? null,
    scope: policy.scope,
    inputBudget: policy.inputBudget,
    outputBudget: policy.outputBudget,
    historyBudget: policy.historyBudget,
    retrievalBudget: policy.retrievalBudget,
    skillBudget: policy.skillBudget,
    toolBudget: policy.toolBudget,
    fallbackInputBudget: policy.fallbackInputBudget,
    fallbackOutputBudget: policy.fallbackOutputBudget,
    enabled: policy.enabled,
  }

  if (policy.id) {
    const existing = await db.tokenOptimizationPolicy.findFirst({ where: { id: policy.id } })
    if (!existing) return NextResponse.json({ error: '策略不存在' }, { status: 404 })
    const updated = await db.tokenOptimizationPolicy.update({
      where: { id: policy.id },
      data: { ...data, version: existing.version + 1 },
    })
    return NextResponse.json({ policy: updated })
  }

  const latest = await db.tokenOptimizationPolicy.findFirst({
    where: { agentId: data.agentId, scope: data.scope },
    orderBy: { version: 'desc' },
  })
  const created = await db.tokenOptimizationPolicy.create({
    data: { ...data, version: (latest?.version ?? 0) + 1, createdBy: session.userId },
  })
  return NextResponse.json({ policy: created }, { status: 201 })
}
