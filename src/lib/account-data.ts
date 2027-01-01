// ====================================================
// 账号数据导出与安全删除
// - 导出仅包含用户自己的业务数据，剔除密码哈希、OTP 密钥/恢复码、
//   Matrix token、服务商 API Key 与会话令牌等敏感字段。
// - 删除账号保护最后一个管理员，级联清理 Session / UserPreference。
// ====================================================

import { db } from '@/lib/db'

export interface AccountDataExport {
  schemaVersion: 1
  exportedAt: string
  account: {
    id: string
    username: string
    email: string
    role: string
    status: string
    createdAt: Date
  }
  preferences: Array<{ key: string; value: string }>
  agents: Array<{ id: string; name: string; type: string; description: string }>
  conversations: Array<{
    id: string
    agentId: string
    title: string
    createdAt: Date
    updatedAt: Date
    messages: Array<{ role: string; content: string; createdAt: Date }>
  }>
  tasks: Array<{
    id: string
    agentId: string
    title: string
    status: string
    prompt: string
    result: string
    createdAt: Date
  }>
  personalGoals: Array<{ title: string; status: string; progress: number; createdAt: Date }>
  personalInbox: Array<{ source: string; title: string; summary: string; status: string; createdAt: Date }>
  counts: Record<string, number>
}

export async function exportAccountData(userId: string): Promise<AccountDataExport | null> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, username: true, email: true, role: true, status: true, createdAt: true },
  })
  if (!user) return null

  const [preferences, agents, conversations, tasks, personalGoals, personalInbox] = await Promise.all([
    db.userPreference.findMany({ where: { userId }, select: { key: true, value: true } }),
    db.agent.findMany({
      where: { createdBy: userId },
      select: { id: true, name: true, type: true, description: true },
    }),
    db.conversation.findMany({
      where: { createdBy: userId },
      select: {
        id: true, agentId: true, title: true, createdAt: true, updatedAt: true,
        messages: { select: { role: true, content: true, createdAt: true }, orderBy: { createdAt: 'asc' }, take: 200 },
      },
      orderBy: { updatedAt: 'desc' },
      take: 200,
    }),
    db.task.findMany({
      where: { createdBy: userId },
      select: { id: true, agentId: true, title: true, status: true, prompt: true, result: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: 500,
    }),
    db.personalGoal.findMany({
      where: { createdBy: userId },
      select: { title: true, status: true, progress: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: 500,
    }).catch(() => [] as Array<{ title: string; status: string; progress: number; createdAt: Date }>),
    db.personalInboxItem.findMany({
      where: { agent: { createdBy: userId } },
      select: { source: true, title: true, summary: true, status: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: 500,
    }).catch(() => [] as Array<{ source: string; title: string; summary: string; status: string; createdAt: Date }>),
  ])

  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    account: user,
    preferences,
    agents,
    conversations,
    tasks,
    personalGoals,
    personalInbox,
    counts: {
      preferences: preferences.length,
      agents: agents.length,
      conversations: conversations.length,
      tasks: tasks.length,
      personalGoals: personalGoals.length,
      personalInbox: personalInbox.length,
    },
  }
}

export type DeleteAccountResult =
  | { ok: true }
  | { ok: false; code: 'NOT_FOUND' | 'LAST_ADMIN' }

export async function deleteOwnAccount(userId: string): Promise<DeleteAccountResult> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true },
  })
  if (!user) return { ok: false, code: 'NOT_FOUND' }
  if (user.role === 'admin') {
    const adminCount = await db.user.count({ where: { role: 'admin' } })
    if (adminCount <= 1) return { ok: false, code: 'LAST_ADMIN' }
  }
  await db.user.delete({ where: { id: userId } })
  return { ok: true }
}
