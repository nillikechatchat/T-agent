import { readFileSync } from 'fs'
import { resolve } from 'path'
import { describe, expect, it } from 'vitest'

const source = readFileSync(
  resolve(__dirname, '../src/app/welcome/page.tsx'),
  'utf8'
)

describe('welcome page public CTA', () => {
  it('reads the registration switch before offering account creation', () => {
    expect(source).toContain("process.env.ALLOW_SELF_REGISTRATION === 'true'")
    expect(source).toContain('const primaryCtaHref = registrationEnabled ? registerHref : loginHref')
    expect(source).toContain("const primaryCtaLabel = registrationEnabled ? '免费开始' : '登录使用'")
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
})
