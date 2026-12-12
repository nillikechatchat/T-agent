import {
  evaluateHarnessTrajectoryWithMoonBit,
  type MoonBitHarnessEvaluation,
} from '@/lib/constraint/moonbit-runtime'
import type { TraceCategory, TraceFeedback } from '@/lib/harness-evolution/types'

export type EngineeringStage = 'requirements' | 'design' | 'implementation' | 'verification' | 'complete'
export type EngineeringRisk = 'low' | 'standard' | 'high'

export interface EngineeringEvidence {
  artifact: string
  event: string
}

export interface EngineeringFlowState {
  risk: EngineeringRisk
  stage: EngineeringStage
  evidence: Partial<Record<EngineeringStage, EngineeringEvidence>>
  events: Array<{ stage: EngineeringStage; event: string; at: string }>
}

const REQUIRED_STAGES: Record<EngineeringRisk, EngineeringStage[]> = {
  low: ['implementation', 'verification'],
  standard: ['requirements', 'design', 'implementation', 'verification'],
  high: ['requirements', 'design', 'implementation', 'verification'],
}

const NEXT_STAGE: Record<EngineeringStage, EngineeringStage | null> = {
  requirements: 'design',
  design: 'implementation',
  implementation: 'verification',
  verification: 'complete',
  complete: null,
}

export function createEngineeringFlow(risk: EngineeringRisk): EngineeringFlowState {
  const stages = REQUIRED_STAGES[risk]
  return { risk, stage: stages[0], evidence: {}, events: [] }
}

export function recordEngineeringEvidence(
  state: EngineeringFlowState,
  stage: EngineeringStage,
  evidence: EngineeringEvidence,
  at = new Date().toISOString(),
): EngineeringFlowState {
  return {
    ...state,
    evidence: { ...state.evidence, [stage]: evidence },
    events: [...state.events, { stage, event: evidence.event, at }],
  }
}

export function advanceEngineeringFlow(state: EngineeringFlowState): EngineeringFlowState {
  const required = REQUIRED_STAGES[state.risk]
  if (state.stage === 'complete') throw new Error('工程流程已完成')
  if (required.includes(state.stage) && !state.evidence[state.stage]) {
    throw new Error(`阶段 ${state.stage} 缺少双通道证据`)
  }

  let next = NEXT_STAGE[state.stage]
  while (next && next !== 'complete' && !required.includes(next)) next = NEXT_STAGE[next]
  return { ...state, stage: next || 'complete' }
}

export interface SubagentInvocationContract {
  parentAgentName?: string
  subagentType: string
  task: string
  constraints?: string[]
  acceptanceCriteria?: string[]
}

export function buildSubagentContractPrompt(
  contract: SubagentInvocationContract
): string {
  const constraints =
    contract.constraints && contract.constraints.length > 0
      ? contract.constraints
      : [
          '仅在被授权的任务边界内执行，避免跨范围修改',
          '如遇工具调用失败请明确报告错误原因而非编造结果',
        ]
  const acceptance =
    contract.acceptanceCriteria && contract.acceptanceCriteria.length > 0
      ? contract.acceptanceCriteria
      : ['直接给出可执行结论或产物摘要', '说明关键验证步骤与依据']

  return [
    `【子智能体调用契约 · 角色：${contract.subagentType}】`,
    contract.parentAgentName ? `父智能体：${contract.parentAgentName}` : '',
    `核心任务：\n${contract.task}`,
    `执行边界：\n${constraints.map((item, idx) => `${idx + 1}. ${item}`).join('\n')}`,
    `验收标准：\n${acceptance.map((item, idx) => `${idx + 1}. ${item}`).join('\n')}`,
  ]
    .filter(Boolean)
    .join('\n\n')
}

export interface TurnHarnessEvaluation {
  category: TraceCategory
  feedback?: TraceFeedback
  flow: EngineeringFlowState
  raw: MoonBitHarnessEvaluation
}

export function evaluateTurnHarness(params: {
  userInput: string
  reply: string
  toolResults?: Array<{ name: string; success: boolean; output: string }>
  verificationScore?: number
  verificationValid?: boolean
  at?: string
}): TurnHarnessEvaluation {
  const raw = evaluateHarnessTrajectoryWithMoonBit(
    params.userInput,
    params.reply,
    params.toolResults ?? [],
    params.verificationScore ?? 1.0,
    params.verificationValid ?? true
  )
  let flow = createEngineeringFlow(raw.risk)
  const required = REQUIRED_STAGES[raw.risk]
  const timestamp = params.at ?? new Date().toISOString()
  for (const stage of required) {
    flow = recordEngineeringEvidence(
      flow,
      stage,
      {
        artifact: raw.evidenceArtifact,
        event: `${stage}:${raw.evidenceEvent}`,
      },
      timestamp
    )
    if (raw.stage === 'complete' || stage !== raw.stage) {
      flow = advanceEngineeringFlow(flow)
    }
    if (flow.stage === raw.stage || flow.stage === 'complete') {
      break
    }
  }
  return {
    category: raw.category,
    feedback:
      raw.feedback === 'positive' || raw.feedback === 'negative'
        ? raw.feedback
        : undefined,
    flow,
    raw,
  }
}
