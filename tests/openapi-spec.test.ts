import { describe, expect, it } from 'vitest'
import { openapiSpec } from '@/lib/openapi'

type SecurityRequirement = Record<string, string[]>
type Operation = {
  tags?: string[]
  security?: SecurityRequirement[]
  responses?: Record<string, unknown>
}

function isOperation(value: unknown): value is Operation {
  return Boolean(value) && typeof value === 'object' && !('$ref' in (value as object))
}

describe('openapi spec', () => {
  const spec = openapiSpec as unknown as Record<string, unknown>

  it('documents bearer tokens as an auth scheme', () => {
    const components = spec.components as Record<string, unknown>
    const schemes = components.securitySchemes as Record<string, Record<string, unknown>>
    expect(schemes.bearerAuth).toMatchObject({ type: 'http', scheme: 'bearer' })
    const info = spec.info as Record<string, unknown>
    expect(String(info.description)).toContain('Authorization: Bearer')
    expect(String(info.description)).toContain('设置 → 账号安全 → API 访问令牌')
  })

  it('documents the account api token routes', () => {
    const paths = spec.paths as Record<string, Record<string, unknown>>
    const list = paths['/account/api-tokens']
    const revoke = paths['/account/api-tokens/{id}']
    expect(list).toBeDefined()
    expect(revoke).toBeDefined()
    expect(isOperation(list?.get) ? (list?.get as Operation).tags?.[0] : '').toBe('API 令牌')
    expect(isOperation(list?.post) ? (list?.post as Operation).security?.[0] : null).toEqual({
      sessionAuth: [],
      csrfAuth: [],
    })
  })

  it('allows bearer auth on session-protected reads', () => {
    const paths = spec.paths as Record<string, Record<string, unknown>>
    const agentsGet = paths['/agents']?.get as Operation
    expect(agentsGet?.security?.[0]).toEqual({ sessionAuth: [], bearerAuth: [] })
  })
})
