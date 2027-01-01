import { describe, expect, it } from 'vitest'
import { openapiSpec } from '@/lib/openapi'

type SecurityRequirement = Record<string, string[]>
type Operation = {
  tags?: string[]
  security?: SecurityRequirement[]
  summary?: string
  responses?: Record<string, unknown>
  requestBody?: {
    content?: Record<string, { schema?: Record<string, unknown> }>
  }
}

function isOperation(value: unknown): value is Operation {
  return Boolean(value) && typeof value === 'object' && !('$ref' in (value as object))
}

const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const

function operations(paths: Record<string, Record<string, unknown>>): Array<[string, string, Operation]> {
  const result: Array<[string, string, Operation]> = []
  for (const [path, item] of Object.entries(paths)) {
    for (const method of HTTP_METHODS) {
      if (isOperation(item?.[method])) {
        result.push([path, method, item[method] as Operation])
      }
    }
  }
  return result
}

function collectRefs(value: unknown, refs: string[] = []): string[] {
  if (!value || typeof value !== 'object') return refs
  if ('$ref' in value && typeof (value as { $ref?: unknown }).$ref === 'string') {
    refs.push((value as { $ref: string }).$ref)
  }
  for (const child of Object.values(value as Record<string, unknown>)) {
    collectRefs(child, refs)
  }
  return refs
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

  it('documents customer integration endpoints beyond core CRUD', () => {
    const paths = spec.paths as Record<string, Record<string, unknown>>
    const expectedPaths = [
      '/workflows',
      '/workflows/{id}',
      '/workflows/run',
      '/workflows/runs',
      '/workflows/runs/{id}',
      '/workflows/runs/{id}/resume',
      '/skills',
      '/skills/{id}',
      '/mcp/servers',
      '/mcp/servers/{id}',
      '/mcp/call',
      '/tool-guard/rules',
      '/tool-guard/rules/{id}',
      '/tool-guard/check',
      '/hitl/pending',
      '/hitl/decide',
      '/usage/quota',
      '/billing',
      '/billing/upgrade-hint',
      '/notifications',
      '/notifications/dismiss',
      '/personal/preferences',
      '/audit-logs',
      '/audit-logs/export',
    ]
    for (const path of expectedPaths) {
      expect(paths[path], `缺少 OpenAPI 路径 ${path}`).toBeDefined()
    }
  })

  it('keeps every operation discoverable with summary and responses', () => {
    const paths = spec.paths as Record<string, Record<string, unknown>>
    for (const [path, method, operation] of operations(paths)) {
      expect(operation.summary, `${method.toUpperCase()} ${path} 缺少 summary`).toBeTruthy()
      expect(operation.responses, `${method.toUpperCase()} ${path} 缺少 responses`).toBeTruthy()
    }
  })

  it('only uses declared tags and gives customer tags real coverage', () => {
    const paths = spec.paths as Record<string, Record<string, unknown>>
    const declared = new Set(
      (spec.tags as Array<{ name: string }>).map((tag) => tag.name)
    )
    const used = new Set<string>()
    for (const [, , operation] of operations(paths)) {
      for (const tag of operation.tags ?? []) used.add(tag)
    }
    for (const tag of used) {
      expect(declared.has(tag), `标签 ${tag} 未在顶层声明`).toBe(true)
    }
    for (const tag of ['工作流', 'Skills', 'MCP', '工具安全', '审批', '用量与计费', '通知', 'Personal', '审计']) {
      expect(used.has(tag), `标签 ${tag} 没有对应端点`).toBe(true)
    }
  })

  it('resolves every schema reference and documents CSV export', () => {
    const refs = collectRefs(spec)
    const schemas = ((spec.components as Record<string, unknown>).schemas ?? {}) as Record<string, unknown>
    for (const ref of refs) {
      expect(ref.startsWith('#/components/schemas/'), `不支持的引用 ${ref}`).toBe(true)
      const name = ref.slice('#/components/schemas/'.length)
      expect(schemas[name], `引用的 schema ${name} 不存在`).toBeDefined()
    }
    const paths = spec.paths as Record<string, Record<string, unknown>>
    const exportGet = paths['/audit-logs/export']?.get as Operation
    const response = exportGet.responses?.['200'] as {
      content?: Record<string, unknown>
    }
    expect(response.content?.['text/csv']).toBeDefined()
  })

  it('matches workflow run and admin mutation contracts', () => {
    const paths = spec.paths as Record<string, Record<string, unknown>>
    const runPost = paths['/workflows/run']?.post as Operation
    const schema = runPost.requestBody?.content?.['application/json']?.schema
    expect(schema?.required).toContain('nodes')

    const mcpCreate = paths['/mcp/servers']?.post as Operation
    expect(mcpCreate.responses?.['403']).toBeDefined()
    const ruleCreate = paths['/tool-guard/rules']?.post as Operation
    expect(ruleCreate.security).toContainEqual({ sessionAuth: [], csrfAuth: [] })
    expect(ruleCreate.security).toContainEqual({ bearerAuth: [] })
  })
})
