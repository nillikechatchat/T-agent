import { describe, expect, it } from 'vitest'
import {
  buildInviteRegistrationHref,
  getRegistrationCtaLabel,
  getRegistrationPolicy,
} from '@/lib/registration-policy'

describe('registration policy', () => {
  it('关闭自助注册时只引导登录', () => {
    const policy = getRegistrationPolicy({ ALLOW_SELF_REGISTRATION: 'false' })
    expect(policy).toEqual({ enabled: false, requiresInvite: true })
    expect(getRegistrationCtaLabel(policy)).toBe('登录使用')
  })

  it('开放注册但要求邀请码时不显示免费开始', () => {
    const policy = getRegistrationPolicy({ ALLOW_SELF_REGISTRATION: 'true' })
    expect(policy).toEqual({ enabled: true, requiresInvite: true })
    expect(getRegistrationCtaLabel(policy)).toBe('使用邀请码开始')
  })

  it('开放免邀请码注册时显示免费开始', () => {
    const policy = getRegistrationPolicy({
      ALLOW_SELF_REGISTRATION: 'true',
      REGISTRATION_REQUIRE_INVITE: 'false',
    })
    expect(policy).toEqual({ enabled: true, requiresInvite: false })
    expect(getRegistrationCtaLabel(policy)).toBe('免费开始使用')
  })

  it('构建可复制的邀请注册链接并拒绝危险 next', () => {
    expect(buildInviteRegistrationHref('https://agent.example.com/', 'abcdef12', '/personal'))
      .toBe('https://agent.example.com/login?mode=register&invite=ABCDEF12&next=%2Fpersonal')
    expect(buildInviteRegistrationHref('https://agent.example.com', 'ABCDEF12'))
      .toBe('https://agent.example.com/login?mode=register&invite=ABCDEF12')
    expect(buildInviteRegistrationHref('https://agent.example.com', 'bad code')).toBe('')
    expect(buildInviteRegistrationHref('https://agent.example.com', 'ABCDEF12', '//evil.com')).toBe(
      'https://agent.example.com/login?mode=register&invite=ABCDEF12'
    )
  })
})
