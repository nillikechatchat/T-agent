export interface RegistrationPolicy {
  enabled: boolean
  requiresInvite: boolean
}

export function getRegistrationPolicy(
  env: Record<string, string | undefined> = process.env
): RegistrationPolicy {
  const read = (key: string): string | undefined => env[key]
  return {
    enabled: read('ALLOW_SELF_REGISTRATION') === 'true',
    requiresInvite: read('REGISTRATION_REQUIRE_INVITE') !== 'false',
  }
}

export function getRegistrationCtaLabel(policy: RegistrationPolicy): string {
  if (!policy.enabled) return '登录使用'
  return policy.requiresInvite ? '使用邀请码开始' : '免费开始使用'
}

export function buildInviteRegistrationHref(
  siteUrl: string,
  code: string,
  next?: string | null
): string {
  const normalizedCode = code.trim().toUpperCase()
  if (!/^[A-Z0-9]{4,16}$/.test(normalizedCode)) return ''
  const params = new URLSearchParams({ mode: 'register', invite: normalizedCode })
  if (next && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/login')) {
    params.set('next', next)
  }
  return `${siteUrl.replace(/\/+$/, '')}/login?${params.toString()}`
}
