import { db } from '@/lib/db'
import { chatCompletion, resolveModel } from '@/lib/llm'
import { executeScheduledTask } from '@/lib/scheduler'
import { recordPersonalOutcome } from '@/lib/personal-flywheel'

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
  steps: Array<{ title: string; status: string; result: string }>
) {
  const summary = steps
    .filter((step) => step.result.trim())
    .slice(-3)
    .map((step) => `${step.title}：${step.result.trim().slice(0, 200)}`)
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
    await db.personalGoalStep.update({
      where: { id: nextStep.id },
      data: {
        status: execution.success ? 'completed' : 'failed',
        result: (execution.success ? execution.reply : execution.error || execution.reply).slice(0, 4000),
        completedAt: execution.success ? new Date() : null,
      },
    })
    const steps = await db.personalGoalStep.findMany({ where: { goalId: goal.id } })
    const completedCount = steps.filter((step) => step.status === 'completed').length
    const progress = Math.round((completedCount / Math.max(1, steps.length)) * 100)
    const allCompleted = completedCount === steps.length
    await db.personalGoal.update({
      where: { id: goal.id },
      data: {
        progress,
        status: allCompleted ? 'completed' : 'active',
        leaseExpiresAt: null,
        nextReviewAt: new Date(now.getTime() + (execution.success ? GOAL_REVIEW_INTERVAL_MS : 30 * 60_000)),
        lastSummary: execution.success
          ? `已完成步骤“${nextStep.title}”`
          : `步骤“${nextStep.title}”执行失败`,
      },
    })
    if (allCompleted) {
      await rememberCompletedGoal(goal, steps).catch(() => {})
    } else if (!execution.success) {
      await recordGoalOutcome(goal, 'goal_failed', steps).catch(() => {})
    }
    return {
      status: execution.success ? (allCompleted ? 'completed' as const : 'advanced' as const) : 'failed' as const,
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
    select: { id: true },
    take: 5,
  })
  const results: Array<Record<string, unknown>> = []
  for (const goal of goals) {
    results.push({ goalId: goal.id, ...(await advancePersonalGoal(goal.id, now)) })
  }
  return results
}
