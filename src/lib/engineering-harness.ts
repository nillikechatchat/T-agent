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
