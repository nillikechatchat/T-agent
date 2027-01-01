import { db } from '@/lib/db'
import { createInviteCode, listInviteCodes } from '@/lib/invites'
import { buildInviteRegistrationHref } from '@/lib/registration-policy'
import { getSiteUrl } from '@/lib/site-url'

export interface CommercialSetupResult {
  inviteCode: string
  registrationLink: string
  created: boolean
}

/** 幂等生成一枚可用邀请码与预填注册链接（已存在有效邀请码时直接复用）。 */
export async function ensureCommercialInvite(options: {
  createdBy: string
  maxUses?: number
  expiresInDays?: number
  note?: string
  siteUrl?: string
  now?: Date
}): Promise<CommercialSetupResult> {
  const now = options.now ?? new Date()
  const existing = (await listInviteCodes(options.createdBy)).find((invite) =>
    !invite.disabled &&
    invite.usedCount < invite.maxUses &&
    (!invite.expiresAt || new Date(invite.expiresAt).getTime() > now.getTime())
  )
  if (existing) {
    return {
      inviteCode: existing.code,
      registrationLink: buildInviteRegistrationHref(options.siteUrl ?? getSiteUrl(), existing.code),
      created: false,
    }
  }
  const expiresInDays = options.expiresInDays ?? 30
  const invite = await createInviteCode({
    createdBy: options.createdBy,
    maxUses: options.maxUses ?? 10,
    expiresAt: expiresInDays > 0
      ? new Date(now.getTime() + expiresInDays * 24 * 60 * 60 * 1000)
      : null,
    note: options.note || 'Commercial setup demo invite',
  })
  return {
    inviteCode: invite.code,
    registrationLink: buildInviteRegistrationHref(options.siteUrl ?? getSiteUrl(), invite.code),
    created: true,
  }
}

/** 查找初始管理员用户 id；未初始化时返回 null（由 ensureDefaultAdmin 负责建号）。 */
export async function findDefaultAdminId(): Promise<string | null> {
  const admin = await db.user.findFirst({
    where: { role: 'admin' },
    orderBy: { createdAt: 'asc' },
    select: { id: true },
  })
  return admin?.id ?? null
}
