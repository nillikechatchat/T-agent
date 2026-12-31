import { db } from '@/lib/db'

export function notificationAgentFilter(role: string, userId: string) {
  return role === 'admin' ? {} : { agent: { createdBy: userId } }
}

export function notificationDismissedKey(userId: string): string {
  return `notifications.dismissed:${userId}`
}

/**
 * 读取平台通知偏好（notify.* 设置项）。
 * 未配置时使用默认值：任务完成与错误告警开启。
 */
export async function getNotificationPreferences(): Promise<{
  taskDone: boolean
  error: boolean
}> {
  const defaults = { taskDone: true, error: true }
  try {
    const rows = await db.setting.findMany({
      where: { key: { in: ['notify.taskDone', 'notify.error'] } },
    })
    const map = new Map(rows.map((row) => [row.key, row.value]))
    return {
      taskDone: map.has('notify.taskDone') ? map.get('notify.taskDone') === 'true' : defaults.taskDone,
      error: map.has('notify.error') ? map.get('notify.error') === 'true' : defaults.error,
    }
  } catch {
    return defaults
  }
}

export async function getDismissedNotifications(userId: string): Promise<string[]> {
  const setting = await db.setting.findUnique({
    where: { key: notificationDismissedKey(userId) },
  })
  if (!setting?.value) return []
  try {
    const parsed: unknown = JSON.parse(setting.value)
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === 'string')
      : []
  } catch {
    return []
  }
}
