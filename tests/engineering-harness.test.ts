import { advanceEngineeringFlow, createEngineeringFlow, recordEngineeringEvidence } from '@/lib/engineering-harness'
import { describe, expect, it } from 'vitest'

describe('Engineering harness', () => {
  it('requires independent artifact and tool event evidence before advancing', () => {
    const flow = createEngineeringFlow('standard')
    expect(() => advanceEngineeringFlow(flow)).toThrow('缺少双通道证据')

    const evidenced = recordEngineeringEvidence(flow, 'requirements', {
      artifact: '.monkeycode/specs/example/requirements.md',
      event: 'feature-design:requirements-written',
    }, '2026-07-29T00:00:00.000Z')
    expect(advanceEngineeringFlow(evidenced).stage).toBe('design')
  })

  it('uses the lightweight implementation path for low-risk work', () => {
    expect(createEngineeringFlow('low').stage).toBe('implementation')
  })
})
