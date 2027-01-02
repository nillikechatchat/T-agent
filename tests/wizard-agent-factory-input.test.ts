import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  enforceUsageQuota: vi.fn(),
  designAgent: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/quota-response', () => ({ enforceUsageQuota: mocks.enforceUsageQuota }))
vi.mock('@/lib/agent-factory', () => ({
  designAgent: mocks.designAgent,
  DOMAIN_SUGGESTIONS: [],
  SCENARIO_SUGGESTIONS: [],
}))

import { POST as postWizard } from '@/app/api/wizard/route'
import { POST as postWizardConfig } from '@/app/api/wizard/config/route'
import { POST as postAgentFactory } from '@/app/api/agent-factory/route'

function request(body: string) {
  return new NextRequest('http://localhost/api/test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  })
}

describe('wizard and agent factory input boundaries', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    mocks.enforceUsageQuota.mockResolvedValue({ ok: true })
    mocks.designAgent.mockResolvedValue({ ok: true })
  })

  it('returns 400 for malformed or non-object bodies instead of 500', async () => {
    for (const handler of [postWizard, postWizardConfig, postAgentFactory]) {
      expect((await handler(request('{bad json'))).status).toBe(400)
      expect((await handler(request('[]'))).status).toBe(400)
    }
    expect(mocks.designAgent).not.toHaveBeenCalled()
  })

  it('rejects non-string idea fields in agent factory', async () => {
    const res = await postAgentFactory(request(JSON.stringify({ idea: { nested: 'x' } })))
    expect(res.status).toBe(400)
    expect(mocks.designAgent).not.toHaveBeenCalled()
  })

  it('rejects oversized domain and scenario fields', async () => {
    const domain = await postAgentFactory(request(JSON.stringify({
      idea: '帮我搭建销售助手',
      domain: 'x'.repeat(81),
    })))
    expect(domain.status).toBe(400)
    const scenario = await postAgentFactory(request(JSON.stringify({
      idea: '帮我搭建销售助手',
      scenario: 'x'.repeat(121),
    })))
    expect(scenario.status).toBe(400)
    expect(mocks.designAgent).not.toHaveBeenCalled()
  })
})
