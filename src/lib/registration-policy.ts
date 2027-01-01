export interface RegistrationPolicy {
  enabled: boolean
  requiresInvite: boolean
}

export function getRegistrationPolicy(env: NodeJS.ProcessEnv = process.env): RegistrationPolicy {
  return {
    enabled: env.ALLOW_SELF_REGISTRATION === 'true',
    requiresInvite: env.REGISTRATION_REQUIRE_INVITE !== 'false',
  }
}

export function getRegistrationCtaLabel(policy: RegistrationPolicy): string {
  if (!policy.enabled) return '登录使用'
  return policy.requiresInvite ? '使用邀请码开始' : '免费开始使用'
}
