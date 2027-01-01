import { ensureDefaultAdmin } from '../src/lib/auth'
import { ensureCommercialInvite, findDefaultAdminId } from '../src/lib/commercial-setup'
import { getRegistrationPolicy } from '../src/lib/registration-policy'
import { getSiteUrl } from '../src/lib/site-url'

async function main() {
  const policy = getRegistrationPolicy()
  if (!policy.enabled) {
    console.log('[commercial-setup] ALLOW_SELF_REGISTRATION 未开启，跳过邀请码生成。')
    return
  }
  await ensureDefaultAdmin()
  const adminId = await findDefaultAdminId()
  if (!adminId) {
    console.warn('[commercial-setup] 尚未初始化管理员，请先登录一次应用或设置 ADMIN_PASSWORD 后启动。')
    return
  }
  const result = await ensureCommercialInvite({
    createdBy: adminId,
    siteUrl: getSiteUrl(),
  })
  console.log(`[commercial-setup] ${result.created ? '已创建' : '复用有效'}邀请码：${result.inviteCode}`)
  console.log(`[commercial-setup] 预填注册链接：${result.registrationLink}`)
}

main().catch((error) => {
  console.error('[commercial-setup] 初始化失败:', error)
  process.exit(1)
})
