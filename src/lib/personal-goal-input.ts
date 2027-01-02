export const PERSONAL_GOAL_FIELD_LIMITS = {
  title: 200,
  description: 4000,
  successCriteria: 2000,
  stepTitle: 160,
  stepDescription: 1200,
} as const
export const PERSONAL_GOAL_MAX_STEPS = 20

export interface PersonalGoalStepInput {
  title: string
  description: string
}

export interface PersonalGoalInput {
  title: string
  description: string
  successCriteria: string
  priority: 'low' | 'medium' | 'high' | 'urgent'
  autonomyLevel: 'suggest' | 'confirm' | 'autonomous'
  deadline: Date | null
  steps?: PersonalGoalStepInput[]
}

const PRIORITIES = new Set(['low', 'medium', 'high', 'urgent'])

export function parsePersonalGoalBody(body: Record<string, unknown>, allowedAutonomyLevels: readonly string[]):
  | { ok: true; value: PersonalGoalInput }
  | { ok: false; error: string } {
  const title = typeof body.title === 'string' ? body.title.trim() : ''
  if (!title || title.length > PERSONAL_GOAL_FIELD_LIMITS.title) {
    return { ok: false, error: `title 必填且不超过 ${PERSONAL_GOAL_FIELD_LIMITS.title} 字符` }
  }
  const description = typeof body.description === 'string' ? body.description.trim() : ''
  if (description.length > PERSONAL_GOAL_FIELD_LIMITS.description) {
    return { ok: false, error: `description 不能超过 ${PERSONAL_GOAL_FIELD_LIMITS.description} 字符` }
  }
  const successCriteria = typeof body.successCriteria === 'string' ? body.successCriteria.trim() : ''
  if (successCriteria.length > PERSONAL_GOAL_FIELD_LIMITS.successCriteria) {
    return { ok: false, error: `successCriteria 不能超过 ${PERSONAL_GOAL_FIELD_LIMITS.successCriteria} 字符` }
  }
  let deadline: Date | null = null
  if (typeof body.deadline === 'string' && body.deadline) {
    deadline = new Date(body.deadline)
    if (Number.isNaN(deadline.getTime())) return { ok: false, error: 'deadline 格式无效' }
  }
  const autonomyLevel = (typeof body.autonomyLevel === 'string' && allowedAutonomyLevels.includes(body.autonomyLevel)
    ? body.autonomyLevel
    : 'confirm') as PersonalGoalInput['autonomyLevel']
  const priority = typeof body.priority === 'string' && PRIORITIES.has(body.priority)
    ? body.priority as PersonalGoalInput['priority']
    : 'medium'
  let steps: PersonalGoalStepInput[] | undefined
  if (body.steps !== undefined) {
    if (!Array.isArray(body.steps)) return { ok: false, error: 'steps 必须是数组' }
    if (body.steps.length > PERSONAL_GOAL_MAX_STEPS) {
      return { ok: false, error: `steps 不能超过 ${PERSONAL_GOAL_MAX_STEPS} 项` }
    }
    steps = body.steps
      .filter((step): step is Record<string, unknown> => Boolean(step && typeof step === 'object'))
      .map((step) => {
        const stepTitle = typeof step.title === 'string' ? step.title.trim() : ''
        const stepDescription = typeof step.description === 'string' ? step.description.trim() : ''
        return { title: stepTitle, description: stepDescription }
      })
    if (steps.some((step) => step.title.length > PERSONAL_GOAL_FIELD_LIMITS.stepTitle ||
        step.description.length > PERSONAL_GOAL_FIELD_LIMITS.stepDescription)) {
      return { ok: false, error: '步骤标题或描述过长' }
    }
  }
  return {
    ok: true,
    value: { title, description, successCriteria, priority, autonomyLevel, deadline, steps },
  }
}
