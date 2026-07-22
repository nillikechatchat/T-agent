import { describe, expect, it } from 'vitest'
import { parseEvolutionCandidateConfig } from '@/lib/evolution/types'

describe('parseEvolutionCandidateConfig', () => {
  it('should accept the restricted personality, rules, and temperature fields', () => {
    expect(parseEvolutionCandidateConfig({ personality: 'calm', rules: 'verify facts', temperature: 0.5 })).toEqual({
      personality: 'calm',
      rules: 'verify facts',
      temperature: 0.5,
    })
  })

  it('should reject empty, invalid, and out-of-range candidate configurations', () => {
    expect(parseEvolutionCandidateConfig({})).toBeNull()
    expect(parseEvolutionCandidateConfig({ temperature: 1.1 })).toBeNull()
    expect(parseEvolutionCandidateConfig({ temperature: '0.5' })).toBeNull()
    expect(parseEvolutionCandidateConfig([])).toBeNull()
  })

  it('should reject fields outside the first-version evolution scope', () => {
    expect(parseEvolutionCandidateConfig({ model: 'other-model' })).toBeNull()
    expect(parseEvolutionCandidateConfig({ capabilities: 'shell' })).toBeNull()
  })
})
