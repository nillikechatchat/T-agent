import { readFileSync } from 'fs'
import { resolve } from 'path'
import { describe, expect, it } from 'vitest'

const source = readFileSync(
  resolve(__dirname, '../src/app/welcome/page.tsx'),
  'utf8'
)

describe('welcome page public CTA', () => {
  it('reads the registration switch before offering account creation', () => {
    expect(source).toContain('getRegistrationPolicy()')
    expect(source).toContain('const primaryCtaHref = registrationEnabled ? registerHref : loginHref')
    expect(source).toContain('getRegistrationCtaLabel(registration)')
  })

  it('guards register-only links with the registration switch', () => {
    const registerHrefOnly = source.match(/href=\{registerHref\}/g) || []
    expect(registerHrefOnly.length).toBeLessThanOrEqual(1)
    expect(source).toContain('{registrationEnabled && (')
  })

  it('preserves source path when redirecting to login', () => {
    expect(source).toContain("loginQuery.set('next', from)")
    expect(source).toContain("registerQuery.set('mode', 'register')")
  })

  it('propagates invite code from welcome to pricing', () => {
    expect(source).toContain("pricingParams.set('invite', sharedInvite)")
    const pricingSource = readFileSync(
      resolve(__dirname, '../src/app/pricing/page.tsx'),
      'utf8'
    )
    expect(pricingSource).toContain("loginParams.set('invite', sharedInvite)")
    expect(pricingSource).toContain("plainLoginParams.set('invite', sharedInvite)")
  })
})
