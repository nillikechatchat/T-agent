import { db } from '@/lib/db'
import { chatCompletion, resolveModel } from '@/lib/llm'
import { logger } from '@/lib/logger'
import { executeScheduledTask } from '@/lib/scheduler'
import { recordPersonalOutcome } from '@/lib/personal-flywheel'
import { buildPersonalGoalReplay } from '@/lib/personal-goal-replay'

export const GOAL_AUTONOMY_LEVELS = ['suggest', 'confirm', 'autonomous'] as const
export type GoalAutonomyLevel = (typeof GOAL_AUTONOMY_LEVELS)[number]

export interface PersonalGoalStepInput {
  title: string
  description?: string
}

export interface CreatePersonalGoalInput {
  agentId: string
  createdBy?: string
  title: string
  description?: string
  successCriteria?: string
  priority?: 'low' | 'medium' | 'high' | 'urgent'
  autonomyLevel?: GoalAutonomyLevel
  deadline?: Date | null
  steps?: PersonalGoalStepInput[]
}

const GOAL_LEASE_MS = 10 * 60_000
const GOAL_REVIEW_INTERVAL_MS = 5 * 60_000
const MAX_STEPS = 12
export const MAX_GOAL_REPLANS = 3

export interface GoalStepVerification {
  passed: boolean
  reason: string
}

const EXPLICIT_FAILURE_PATTERN = /(?:无法完成|未能完成|未能实际完成|无法执行该步骤|步骤未完成|目标未达成|执行失败|中止执行|抱歉[，,]?\s*(?:我)?无法|unable to (?:complete|perform)|i (?:could not|couldn't) (?:complete|finish)|failed to complete)/i

export function normalizeGoalSteps(
  steps: PersonalGoalStepInput[] | undefined,
  title: string
): PersonalGoalStepInput[] {
  const normalized = (steps ?? [])
    .filter((step) => step && typeof step.title === 'string' && step.title.trim())
    .slice(0, MAX_STEPS)
    .map((step) => ({
      title: step.title.trim().slice(0, 160),
      description: (step.description || '').trim().slice(0, 1200),
    }))
  if (normalized.length > 0) return normalized
  return [
    { title: `明确“${title.slice(0, 80)}”的完成标准`, description: '把目标转成可验证的结果、约束和截止时间。' },
    { title: '收集必要信息与资源', description: '检查已有记忆、文件、连接器和缺失信息。' },
    { title: '执行核心行动', description: '完成最关键的工作，并在需要授权时请求用户确认。' },
    { title: '验证结果并沉淀经验', description: '检查成功标准，记录结果和可复用经验。' },
  ]
}

function parsePlannedSteps(content: string, title: string): PersonalGoalStepInput[] {
  try {
    const cleaned = content.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '')
    const parsed = JSON.parse(cleaned) as unknown
    const candidate = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { steps?: unknown }).steps)
        ? (parsed as { steps: unknown[] }).steps
        : []
    const steps = candidate.map((item) => {
      if (typeof item === 'string') return { title: item }
      if (!item || typeof item !== 'object') return null
      const record = item as Record<string, unknown>
      if (typeof record.title !== 'string') return null
      return {
        title: record.title,
        description: typeof record.description === 'string' ? record.description : '',
      }
    }).filter((step): step is PersonalGoalStepInput => Boolean(step))
    return normalizeGoalSteps(steps.length >= 2 ? steps : undefined, title)
  } catch {
    return normalizeGoalSteps(undefined, title)
  }
}

export async function generatePersonalGoalPlan(input: CreatePersonalGoalInput): Promise<PersonalGoalStepInput[]> {
  if (input.steps && input.steps.length > 0) return normalizeGoalSteps(input.steps, input.title)
  try {
    const model = await resolveModel()
    const result = await chatCompletion([
      {
        role: 'system',
        content: '你是 Personal Agent 的目标规划器。只输出 JSON：{"steps":[{"title":"...","description":"..."}]}。步骤必须是 3-8 个可执行、可验证的阶段；不要假设未提供的用户事实；涉及发送、购买、删除或权限变更的步骤要明确需要用户确认。',
      },
      {
        role: 'user',
        content: JSON.stringify({
          title: input.title,
          description: input.description || '',
          successCriteria: input.successCriteria || '',
          deadline: input.deadline?.toISOString() || null,
          autonomyLevel: input.autonomyLevel || 'confirm',
        }),
      },
    ], { model, temperature: 0.2, agentId: input.agentId, taskType: 'analysis' })
    return parsePlannedSteps(result.content || '', input.title)
  } catch {
    return normalizeGoalSteps(undefined, input.title)
  }
}

function parseStepPayload(content: string): PersonalGoalStepInput[] | null {
  try {
    const cleaned = content.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '')
    const parsed = JSON.parse(cleaned) as unknown
    const candidate = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { steps?: unknown }).steps)
        ? (parsed as { steps: unknown[] }).steps
        : []
    const steps = candidate.map((item) => {
      if (typeof item === 'string') return { title: item }
      if (!item || typeof item !== 'object') return null
      const record = item as Record<string, unknown>
      if (typeof record.title !== 'string') return null
      return {
        title: record.title,
        description: typeof record.description === 'string' ? record.description : '',
      }
    }).filter((step): step is PersonalGoalStepInput => Boolean(step))
    return steps.length > 0 ? steps : null
  } catch {
    return null
  }
}

function fallbackReplanSteps(
  goalTitle: string,
  failedStepTitle: string,
  feedback: string
): PersonalGoalStepInput[] {
  return normalizeGoalSteps([
    {
      title: `诊断阻塞并调整策略：${failedStepTitle}`.slice(0, 160),
      description: `复盘失败原因：${feedback.slice(0, 300) || '执行未通过验证'}。选择更低风险、可验证的替代路径，不重复无效操作。`,
    },
    {
      title: `执行调整后的关键行动：${goalTitle}`.slice(0, 160),
      description: '完成最小可验证结果；涉及发送、购买、删除或权限变更时仍先请求用户确认。',
    },
    {
      title: '对照成功标准完成验证与收尾',
      description: '逐项核验实际产出，记录证据、剩余风险和仍需用户决定的事项。',
    },
  ], goalTitle)
}

async function generateReplanSteps(
  goal: {
    agentId: string
    title: string
    description: string
    successCriteria: string
    steps: Array<{ title: string; status: string; result: string }>
  },
  failedStepTitle: string,
  feedback: string
): Promise<PersonalGoalStepInput[]> {
  const completed = goal.steps
    .filter((step) => step.status === 'completed')
    .map((step) => ({ title: step.title, result: step.result.slice(0, 500) }))
  try {
    const model = await resolveModel()
    const result = await chatCompletion([
      {
        role: 'system',
        content: '你是 Personal Agent 的恢复规划器。根据已完成步骤、失败反馈和成功标准，重写尚未完成的步骤。只输出 JSON：{"steps":[{"title":"...","description":"..."}]}。给出 1-6 个可执行、可验证的步骤；先处理阻塞，再换用不同策略；不要重复已知失败做法，不要假设未提供的用户事实，涉及发送、购买、删除或权限变更时必须要求用户确认。',
      },
      {
        role: 'user',
        content: JSON.stringify({
          goal: goal.title,
          description: goal.description,
          successCriteria: goal.successCriteria,
          completed,
          failedStep: failedStepTitle,
          failureFeedback: feedback.slice(0, 1500),
        }),
      },
    ], { model, temperature: 0.2, agentId: goal.agentId, taskType: 'analysis' })
    const parsed = typeof result?.content === 'string' ? parseStepPayload(result.content) : null
    if (parsed) return normalizeGoalSteps(parsed.slice(0, 6), goal.title)
  } catch {
    return fallbackReplanSteps(goal.title, failedStepTitle, feedback)
  }
  return fallbackReplanSteps(goal.title, failedStepTitle, feedback)
}

function parseVerification(content: string | undefined): GoalStepVerification | null {
  if (!content) return null
  try {
    const cleaned = content.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '')
    const parsed = JSON.parse(cleaned) as unknown
    if (!parsed || typeof parsed !== 'object') return null
    const record = parsed as Record<string, unknown>
    if (typeof record.passed !== 'boolean') return null
    return {
      passed: record.passed,
      reason: typeof record.reason === 'string' && record.reason.trim()
        ? record.reason.trim().slice(0, 400)
        : record.passed ? '结果通过验证' : '结果未通过验证',
    }
  } catch {
    return null
  }
}

export async function verifyGoalStepResult(input: {
  agentId: string
  goalTitle: string
  successCriteria: string
  stepTitle: string
  stepDescription: string
  reply: string
}): Promise<GoalStepVerification> {
  const reply = input.reply.trim()
  if (!reply) {
    return { passed: false, reason: '执行结果为空，无法证明步骤已完成' }
  }
  if (EXPLICIT_FAILURE_PATTERN.test(reply.slice(0, 4000))) {
    return { passed: false, reason: '执行结果明确表示步骤未完成或执行失败' }
  }
  try {
    const model = await resolveModel()
    const result = await chatCompletion([
      {
        role: 'system',
        content: '你是 Personal Agent 的结果验收器。只输出 JSON：{"passed":true|false,"reason":"简短理由"}。根据步骤目标和成功标准判断执行结果是否真的完成了当前步骤。只有计划、承诺、建议或“无法完成/尚未完成”不算完成；不要要求外部系统凭证，但如果结果没有可核验的产出，应判为 false。',
      },
      {
        role: 'user',
        content: JSON.stringify({
          goal: input.goalTitle,
          successCriteria: input.successCriteria,
          step: input.stepTitle,
          stepDescription: input.stepDescription,
          result: reply.slice(0, 6000),
        }),
      },
    ], { model, temperature: 0, agentId: input.agentId, taskType: 'analysis' })
    const parsed = parseVerification(result?.content)
    if (parsed) return parsed
  } catch {
    return { passed: true, reason: '未发现明确失败信号，按执行结果继续' }
  }
  return { passed: true, reason: '未发现明确失败信号，按执行结果继续' }
}

async function applyGoalReplan(
  goal: {
    id: string
    agentId: string
    title: string
    description: string
    successCriteria: string
    replanCount?: number
    steps: Array<{ title: string; status: string; result: string }>
  },
  failedStepTitle: string,
  feedback: string,
  now: Date
) {
  const completedCount = goal.steps.filter((step) => step.status === 'completed').length
  const steps = await generateReplanSteps(goal, failedStepTitle, feedback)
  await db.personalGoalStep.deleteMany({
    where: { goalId: goal.id, status: { not: 'completed' } },
  })
  await db.personalGoalStep.createMany({
    data: steps.map((step, index) => ({
      goalId: goal.id,
      position: completedCount + index,
      title: step.title,
      description: step.description || '',
    })),
  })
  const replanCount = (goal.replanCount ?? 0) + 1
  const progress = Math.round((completedCount / Math.max(1, completedCount + steps.length)) * 100)
  const lastSummary = `已根据失败反馈重规划剩余 ${steps.length} 个步骤（第 ${replanCount}/${MAX_GOAL_REPLANS} 次）`
  await db.personalGoal.update({
    where: { id: goal.id },
    data: {
      progress,
      status: 'active',
      leaseExpiresAt: null,
      nextReviewAt: now,
      replanCount: { increment: 1 },
      lastSummary,
    },
  })
  return { steps, replanCount, progress, lastSummary }
}

export async function createPersonalGoal(input: CreatePersonalGoalInput) {
  const title = input.title.trim().slice(0, 200)
  if (!title) throw new Error('目标标题不能为空')
  const autonomyLevel = GOAL_AUTONOMY_LEVELS.includes(input.autonomyLevel || 'confirm')
    ? input.autonomyLevel || 'confirm'
    : 'confirm'
  const steps = await generatePersonalGoalPlan({ ...input, title, autonomyLevel })
  const goal = await db.personalGoal.create({
    data: {
      agentId: input.agentId,
      createdBy: input.createdBy || '',
      title,
      description: (input.description || '').trim().slice(0, 4000),
      successCriteria: (input.successCriteria || '').trim().slice(0, 2000),
      priority: input.priority || 'medium',
      autonomyLevel,
      deadline: input.deadline || null,
      status: autonomyLevel === 'suggest' ? 'waiting_user' : 'active',
      nextReviewAt: new Date(),
    },
  })
  try {
    await db.personalGoalStep.createMany({
      data: steps.map((step, position) => ({
        goalId: goal.id,
        position,
        title: step.title,
        description: step.description || '',
      })),
    })
  } catch (error) {
    await db.personalGoal.delete({ where: { id: goal.id } }).catch(() => {})
    throw error
  }
  return db.personalGoal.findUnique({ where: { id: goal.id }, include: { steps: { orderBy: { position: 'asc' } } } })
}

export async function listPersonalGoals(agentId: string, includeCompleted = true) {
  return db.personalGoal.findMany({
    where: {
      agentId,
      ...(includeCompleted ? {} : { status: { in: ['active', 'waiting_user', 'paused'] } }),
    },
    orderBy: [{ updatedAt: 'desc' }],
    include: { steps: { orderBy: { position: 'asc' } } },
    take: 50,
  })
}

/**
 * 永久删除目标及其步骤（按 agentId 隔离，防止跨智能体误删）。
 * 关联任务与历史记忆保留，便于追溯已完成的工作。
 */
export async function deletePersonalGoal(agentId: string, goalId: string): Promise<boolean> {
  const existing = await db.personalGoal.findFirst({
    where: { id: goalId, agentId },
    select: { id: true },
  })
  if (!existing) return false
  await db.personalGoal.delete({ where: { id: goalId } })
  return true
}

export async function updatePersonalGoalStatus(
  agentId: string,
  goalId: string,
  status: 'active' | 'paused' | 'cancelled'
) {
  const existing = await db.personalGoal.findFirst({ where: { id: goalId, agentId } })
  if (!existing) return null
  if (existing.status === 'completed' || existing.status === 'cancelled') return null
  return db.personalGoal.update({
    where: { id: goalId },
    data: {
      status,
      leaseExpiresAt: null,
      ...(status === 'active'
        ? {
            nextReviewAt: new Date(),
            ...(existing.autonomyLevel === 'suggest' ? { autonomyLevel: 'confirm' } : {}),
          }
        : {}),
    },
    include: { steps: { orderBy: { position: 'asc' } } },
  })
}

async function rememberCompletedGoal(
  goal: {
    id: string
    agentId: string
    createdBy: string
    title: string
    successCriteria: string
  },
  steps: Array<{ title: string; status: string; result: string }>
) {
  const completedSteps = steps.filter((step) => step.status === 'completed')
  const results = completedSteps
    .filter((step) => step.result.trim())
    .slice(-6)
    .map((step) => `${step.title}：${step.result.trim().slice(0, 500)}`)
    .join('\n')
  const content = [
    `已完成长期目标：${goal.title}`,
    goal.successCriteria ? `成功标准：${goal.successCriteria}` : '',
    results ? `执行结果：\n${results}` : '',
  ].filter(Boolean).join('\n').slice(0, 4000)
  const existing = await db.memory.findFirst({
    where: { agentId: goal.agentId, sourceId: goal.id, source: 'system' },
    select: { id: true },
  })
  const data = {
    type: 'long_term',
    category: 'event',
    content,
    summary: `完成长期目标：${goal.title}`.slice(0, 240),
    importance: 0.75,
    source: 'system',
    sourceId: goal.id,
    tags: 'personal_goal,goal_completed',
  }
  if (existing) {
    await db.memory.update({ where: { id: existing.id }, data })
    return existing.id
  }
  const memory = await db.memory.create({
    data: { agentId: goal.agentId, ...data },
    select: { id: true },
  })
  await recordGoalOutcome(goal, 'goal_completed', steps).catch(() => {})
  return memory.id
}

async function recordGoalOutcome(
  goal: { id: string; agentId: string; title: string },
  source: 'goal_completed' | 'goal_failed',
  steps: Array<{ title: string; status: string; result: string }>,
  failureReason = ''
) {
  const summary = steps
    .filter((step) => (step.result || '').trim())
    .slice(-3)
    .map((step) => `${step.title || '步骤'}：${(step.result || '').trim().slice(0, 200)}`)
    .join('\n')
  return recordPersonalOutcome({
    agentId: goal.agentId,
    source,
    sourceId: goal.id,
    inputSummary: `${goal.title}${summary ? `\n${summary}` : ''}`,
    category: 'personal_goal',
    outcome: {
      goalTitle: goal.title,
      status: source === 'goal_completed' ? 'completed' : 'failed',
      completedSteps: steps.filter((step) => step.status === 'completed').length,
      totalSteps: steps.length,
      ...(failureReason ? { failureReason: failureReason.slice(0, 300) } : {}),
    },
  })
}

export async function retryPersonalGoal(goalId: string, stepId?: string) {
  const goal = await db.personalGoal.findUnique({
    where: { id: goalId },
    include: { steps: { orderBy: { position: 'asc' } } },
  })
  if (!goal || goal.status === 'completed' || goal.status === 'cancelled') return null
  const failedStep = goal.steps.find((step) => step.status === 'failed' && (!stepId || step.id === stepId))
  if (!failedStep) return null

  await db.personalGoalStep.update({
    where: { id: failedStep.id },
    data: {
      status: 'pending',
      taskId: '',
      result: '',
      startedAt: null,
      completedAt: null,
    },
  })
  await db.personalGoal.update({
    where: { id: goal.id },
    data: {
      status: 'active',
      leaseExpiresAt: null,
      nextReviewAt: new Date(),
      lastSummary: `已重置失败步骤“${failedStep.title}”，等待重新推进`,
    },
  })
  return db.personalGoal.findUnique({
    where: { id: goal.id },
    include: { steps: { orderBy: { position: 'asc' } } },
  })
}

export async function replanPersonalGoal(goalId: string, feedback = '', now = new Date()) {
  const goal = await db.personalGoal.findUnique({
    where: { id: goalId },
    include: { steps: { orderBy: { position: 'asc' } } },
  })
  if (!goal || goal.status === 'completed' || goal.status === 'cancelled') return null
  if ((goal.replanCount ?? 0) >= MAX_GOAL_REPLANS) return null
  if (goal.steps.some((step) => step.status === 'running')) return null
  const failedStep = goal.steps.find((step) => step.status === 'failed')
    || goal.steps.find((step) => step.status !== 'completed')
  const effectiveFeedback = (feedback || failedStep?.result || '用户请求重新规划剩余步骤').trim().slice(0, 1500)
  await applyGoalReplan(goal, failedStep?.title || goal.title, effectiveFeedback, now)
  return db.personalGoal.findUnique({
    where: { id: goal.id },
    include: { steps: { orderBy: { position: 'asc' } } },
  })
}

async function reconcileRunningStep(step: {
  id: string
  taskId: string
  status: string
}) {
  if (step.status !== 'running' || !step.taskId) return false
  const task = await db.task.findUnique({ where: { id: step.taskId } })
  if (task?.status === 'completed') {
    await db.personalGoalStep.update({
      where: { id: step.id },
      data: {
        status: 'completed',
        result: task.result.slice(0, 4000),
        completedAt: new Date(),
      },
    })
    return true
  }
  if (task?.status === 'failed' || !task) {
    await db.personalGoalStep.update({
      where: { id: step.id },
      data: {
        status: 'failed',
        result: task?.result?.slice(0, 2000) || '关联任务已丢失或中断',
      },
    })
    return true
  }
  return false
}

export async function advancePersonalGoal(goalId: string, now = new Date()) {
  const leaseExpiresAt = new Date(now.getTime() + GOAL_LEASE_MS)
  const claimed = await db.personalGoal.updateMany({
    where: {
      id: goalId,
      status: 'active',
      nextReviewAt: { lte: now },
      OR: [{ leaseExpiresAt: null }, { leaseExpiresAt: { lt: now } }],
    },
    data: { leaseExpiresAt, lastReviewAt: now },
  })
  if (claimed.count !== 1) return { status: 'skipped' as const, reason: '目标未到期、已暂停或正在推进' }

  try {
    const goal = await db.personalGoal.findUnique({
      where: { id: goalId },
      include: { steps: { orderBy: { position: 'asc' } } },
    })
    if (!goal) return { status: 'not_found' as const }
    if (goal.autonomyLevel === 'suggest') {
      await db.personalGoal.update({
        where: { id: goal.id },
        data: { status: 'waiting_user', leaseExpiresAt: null, lastSummary: '等待用户确认是否开始执行' },
      })
      return { status: 'waiting_user' as const, goal }
    }

    for (const step of goal.steps.filter((item) => item.status === 'running')) {
      await reconcileRunningStep(step)
    }
    const refreshed = await db.personalGoal.findUnique({
      where: { id: goal.id },
      include: { steps: { orderBy: { position: 'asc' } } },
    })
    if (!refreshed) return { status: 'not_found' as const }
    const running = refreshed.steps.find((step) => step.status === 'running')
    if (running) {
      await db.personalGoal.update({
        where: { id: goal.id },
        data: {
          leaseExpiresAt: null,
          nextReviewAt: new Date(now.getTime() + GOAL_REVIEW_INTERVAL_MS),
          lastSummary: `步骤“${running.title}”仍在执行`,
        },
      })
      return { status: 'step_running' as const, goal: refreshed, step: running }
    }

    const nextStep = refreshed.steps.find((step) => step.status !== 'completed')
    if (!nextStep) {
      await db.personalGoal.update({
        where: { id: goal.id },
        data: {
          status: 'completed',
          progress: 100,
          leaseExpiresAt: null,
          lastSummary: '全部步骤已完成',
        },
      })
      await rememberCompletedGoal(refreshed, refreshed.steps).catch(() => {})
      return { status: 'completed' as const, goal: refreshed }
    }
    if (nextStep.status === 'failed') {
      await db.personalGoal.update({
        where: { id: goal.id },
        data: {
          leaseExpiresAt: null,
          nextReviewAt: new Date(now.getTime() + 30 * 60_000),
          lastSummary: `步骤“${nextStep.title}”失败，等待重试或用户介入`,
        },
      })
      return { status: 'blocked' as const, goal: refreshed, step: nextStep }
    }

    const task = await db.task.create({
      data: {
        agentId: goal.agentId,
        title: `[目标推进] ${nextStep.title}`.slice(0, 180),
        description: nextStep.description || goal.description,
        status: 'pending',
        priority: goal.priority,
        dueDate: goal.deadline,
        scheduleType: 'none',
        scheduleEnabled: false,
        prompt: `你正在持续推进用户的长期目标。\n目标：${goal.title}\n说明：${goal.description}\n成功标准：${goal.successCriteria || '未设置'}\n当前步骤：${nextStep.title}\n步骤说明：${nextStep.description}\n\n请完成当前步骤并给出可验证结果；如涉及发送、购买、删除、权限变更或其他高风险操作，必须先请求用户确认。不要声称未实际完成的操作已经完成。`,
        createdBy: goal.createdBy,
      },
    })
    await db.personalGoalStep.update({
      where: { id: nextStep.id },
      data: { status: 'running', taskId: task.id, startedAt: new Date() },
    })
    const execution = await executeScheduledTask(task.id)
    const verification: GoalStepVerification = execution.success
      ? await verifyGoalStepResult({
          agentId: goal.agentId,
          goalTitle: goal.title,
          successCriteria: goal.successCriteria,
          stepTitle: nextStep.title,
          stepDescription: nextStep.description,
          reply: execution.reply,
        })
      : {
          passed: false,
          reason: execution.error || execution.reply || '任务执行失败',
        }
    const stepSucceeded = execution.success && verification.passed
    const stepResult = (stepSucceeded ? execution.reply : execution.reply || execution.error || verification.reason).slice(0, 4000)
    await db.personalGoalStep.update({
      where: { id: nextStep.id },
      data: {
        status: stepSucceeded ? 'completed' : 'failed',
        result: stepResult,
        verificationNote: verification.reason.slice(0, 1000),
        completedAt: stepSucceeded ? new Date() : null,
      },
    })
    if (!stepSucceeded) {
      await db.task.update({
        where: { id: task.id },
        data: {
          status: 'failed',
          result: `验收未通过：${verification.reason}`.slice(0, 4000),
        },
      }).catch(() => {})
    }
    const steps = await db.personalGoalStep.findMany({ where: { goalId: goal.id } })
    const completedCount = steps.filter((step) => step.status === 'completed').length
    const progress = Math.round((completedCount / Math.max(1, steps.length)) * 100)
    const allCompleted = completedCount === steps.length

    if (!stepSucceeded) {
      const failureReason = verification.reason || execution.error || '执行失败'
      await recordGoalOutcome(goal, 'goal_failed', steps, failureReason).catch(() => {})
      const canAutoReplan = goal.autonomyLevel === 'autonomous'
        && (goal.replanCount ?? 0) < MAX_GOAL_REPLANS
      if (canAutoReplan) {
        try {
          const failedSnapshot = {
            ...refreshed,
            steps: refreshed.steps.map((step) => (
              step.id === nextStep.id
                ? { ...step, status: 'failed', result: stepResult }
                : step
            )),
          }
          const replanned = await applyGoalReplan(failedSnapshot, nextStep.title, failureReason, now)
          return {
            status: 'replanned' as const,
            goal,
            step: nextStep,
            taskId: task.id,
            replanCount: replanned.replanCount,
          }
        } catch {
          logger.warn('Personal Agent 目标重规划失败，保留失败步骤等待用户处理', { goalId, stepId: nextStep.id })
        }
      }
      await db.personalGoal.update({
        where: { id: goal.id },
        data: {
          progress,
          status: 'active',
          leaseExpiresAt: null,
          nextReviewAt: new Date(now.getTime() + 30 * 60_000),
          lastSummary: `步骤“${nextStep.title}”未通过验收：${failureReason.slice(0, 160)}`,
        },
      })
      return {
        status: 'failed' as const,
        goal,
        step: nextStep,
        taskId: task.id,
      }
    }

    await db.personalGoal.update({
      where: { id: goal.id },
      data: {
        progress,
        status: allCompleted ? 'completed' : 'active',
        leaseExpiresAt: null,
        nextReviewAt: new Date(now.getTime() + GOAL_REVIEW_INTERVAL_MS),
        lastSummary: `已完成步骤“${nextStep.title}”`,
      },
    })
    if (allCompleted) {
      await rememberCompletedGoal(goal, steps).catch(() => {})
    }
    return {
      status: allCompleted ? 'completed' as const : 'advanced' as const,
      goal,
      step: nextStep,
      taskId: task.id,
    }
  } finally {
    await db.personalGoal.updateMany({
      where: { id: goalId, leaseExpiresAt },
      data: { leaseExpiresAt: null },
    }).catch(() => {})
  }
}

export async function reviewPersonalGoals(now = new Date()) {
  const goals = await db.personalGoal.findMany({
    where: {
      status: 'active',
      nextReviewAt: { lte: now },
      OR: [{ leaseExpiresAt: null }, { leaseExpiresAt: { lt: now } }],
    },
    orderBy: [{ priority: 'desc' }, { nextReviewAt: 'asc' }],
    select: { id: true, agentId: true },
    take: 5,
  })
  const gatedGoalIds = new Map<string, {
    gate: string
    reasonCode: string
    confidence: number
    statement: string
  }>()
  for (const agentId of new Set(goals.map((goal) => goal.agentId))) {
    const replay = await buildPersonalGoalReplay(agentId, { now }).catch(() => null)
    if (!replay) continue
    for (const entry of replay.replays) {
      if (!entry.suppressed) continue
      gatedGoalIds.set(entry.goalId, {
        gate: entry.gate,
        reasonCode: entry.gateReasonCode,
        confidence: entry.gateConfidence,
        statement: entry.statement,
      })
    }
  }
  const results: Array<Record<string, unknown>> = []
  for (const goal of goals) {
    const gate = gatedGoalIds.get(goal.id)
    if (gate) {
      await db.personalGoal.update({
        where: { id: goal.id },
        data: {
          leaseExpiresAt: null,
          nextReviewAt: new Date(now.getTime() + 30 * 60_000),
          lastSummary: `离线回放门控暂缓自动推进：${gate.statement}`.slice(0, 1000),
        },
      }).catch(() => {})
      results.push({
        goalId: goal.id,
        status: 'gated',
        gate: gate.gate,
        reasonCode: gate.reasonCode,
        confidence: gate.confidence,
      })
      continue
    }
    results.push({ goalId: goal.id, ...(await advancePersonalGoal(goal.id, now)) })
  }
  return results
}
