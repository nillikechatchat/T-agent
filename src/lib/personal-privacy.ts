import { db } from '@/lib/db'
import { listActiveActionStates, type PersonalActionState } from '@/lib/personal-action-states'

export interface PersonalDataExport {
  schemaVersion: 1
  exportedAt: string
  agent: {
    id: string
    name: string
    type: string
    description: string
  }
  profile: Array<{ label: string; content: string; version: number; updatedAt: Date }>
  memoryBlockHistory: Array<{
    label: string
    action: string
    contentBefore: string
    contentAfter: string
    version: number
    createdAt: Date
  }>
  memories: Array<{
    type: string
    category: string
    content: string
    summary: string
    importance: number
    tags: string
    createdAt: Date
  }>
  goals: unknown[]
  inbox: unknown[]
  tasks: unknown[]
  reminders: unknown[]
  conversations: unknown[]
  actionStates: PersonalActionState[]
  counts: Record<string, number>
}

/**
 * 导出 Personal Agent 掌握的用户数据。只选取对用户有意义的字段，
 * 不导出模型密钥、会话令牌、工具审批快照或内部执行轨迹。
 */
export async function exportPersonalData(agentId: string, requestedBy: string): Promise<PersonalDataExport> {
  const [agentRecord, profile, history, memories, goals, inbox, tasks, reminders, conversations] = await Promise.all([
    db.agent.findUnique({
      where: { id: agentId },
      select: { id: true, name: true, type: true, description: true, createdBy: true },
    }),
    db.memoryBlock.findMany({
      where: { agentId },
      orderBy: [{ pinned: 'desc' }, { updatedAt: 'desc' }],
      select: { label: true, content: true, version: true, updatedAt: true },
    }),
    db.memoryBlockRevision.findMany({
      where: { agentId },
      orderBy: { createdAt: 'desc' },
      take: 500,
      select: { label: true, action: true, contentBefore: true, contentAfter: true, version: true, createdAt: true },
    }),
    db.memory.findMany({
      where: { agentId },
      orderBy: [{ importance: 'desc' }, { createdAt: 'desc' }],
      take: 1000,
      select: { type: true, category: true, content: true, summary: true, importance: true, tags: true, createdAt: true },
    }),
    db.personalGoal.findMany({
      where: { agentId },
      orderBy: { createdAt: 'desc' },
      take: 500,
      select: {
        title: true, description: true, successCriteria: true, status: true,
        priority: true, autonomyLevel: true, progress: true, deadline: true,
        lastSummary: true, createdAt: true, updatedAt: true,
        steps: {
          orderBy: { position: 'asc' },
          select: {
            position: true, title: true, description: true, status: true,
            result: true, startedAt: true, completedAt: true,
          },
        },
      },
    }),
    db.personalInboxItem.findMany({
      where: { agentId },
      orderBy: { createdAt: 'desc' },
      take: 1000,
      select: {
        source: true, kind: true, title: true, summary: true, content: true,
        sender: true, url: true, status: true, priority: true,
        occurredAt: true, dueAt: true, createdAt: true, updatedAt: true,
      },
    }),
    db.task.findMany({
      where: { agentId },
      orderBy: { createdAt: 'desc' },
      take: 500,
      select: {
        title: true, description: true, prompt: true, status: true, priority: true,
        progress: true, result: true, dueDate: true, createdAt: true, updatedAt: true,
      },
    }),
    db.prospectiveMemory.findMany({
      where: { agentId },
      orderBy: { createdAt: 'desc' },
      take: 500,
      select: {
        intention: true, triggerType: true, triggerAt: true, contextTags: true,
        status: true, firedAt: true, fireResult: true, createdAt: true,
      },
    }),
    db.conversation.findMany({
      where: { agentId },
      orderBy: { updatedAt: 'desc' },
      take: 50,
      select: {
        title: true, createdAt: true, updatedAt: true,
        messages: {
          orderBy: { createdAt: 'asc' },
          take: 100,
          select: { role: true, content: true, createdAt: true },
        },
      },
    }),
  ])
  if (!agentRecord) throw new Error('智能体不存在')
  const actionStates = agentRecord.createdBy
    ? await listActiveActionStates(agentRecord.createdBy, agentId).catch(() => [])
    : []
  const agent = {
    id: agentRecord.id,
    name: agentRecord.name,
    type: agentRecord.type,
    description: agentRecord.description,
  }

  await db.auditLog.create({
    data: {
      agentId,
      userId: requestedBy,
      action: 'personal.data.export',
      resource: `agent:${agentId}`,
      details: JSON.stringify({
        counts: {
          profile: profile.length,
          history: history.length,
          memories: memories.length,
          goals: goals.length,
          inbox: inbox.length,
          tasks: tasks.length,
          reminders: reminders.length,
          conversations: conversations.length,
          actionStates: actionStates.length,
        },
      }),
    },
  }).catch(() => {})

  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    agent,
    profile,
    memoryBlockHistory: history,
    memories,
    goals,
    inbox,
    tasks,
    reminders,
    conversations,
    actionStates,
    counts: {
      profile: profile.length,
      memoryBlockHistory: history.length,
      memories: memories.length,
      goals: goals.length,
      inbox: inbox.length,
      tasks: tasks.length,
      reminders: reminders.length,
      conversations: conversations.length,
      actionStates: actionStates.length,
    },
  }
}
