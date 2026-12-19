import { db } from '@/lib/db'

export function notificationAgentFilter(role: string, userId: string) {
  return role === 'admin' ? {} : { agent: { createdBy: userId } }
}

export function notificationDismissedKey(userId: string): string {
  return `notifications.dismissed:${userId}`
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
