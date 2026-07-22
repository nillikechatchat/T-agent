import { describe, expect, it } from 'vitest'
import { parseMetaSkillConfig, redactText, DEFAULT_META_SKILL_CONFIG } from '@/lib/harness-evolution/types'

describe('parseMetaSkillConfig', () => {
  it('should accept valid config overrides', () => {
    const result = parseMetaSkillConfig({ validationThreshold: 0.1, minTrajectoryCount: 5 })
    expect(result).toEqual({ ...DEFAULT_META_SKILL_CONFIG, validationThreshold: 0.1, minTrajectoryCount: 5 })
  })

  it('should reject invalid strategy and out-of-range values', () => {
    expect(parseMetaSkillConfig({ skillGenerationStrategy: 'invalid' })).toBeNull()
    expect(parseMetaSkillConfig({ validationThreshold: -0.1 })).toBeNull()
    expect(parseMetaSkillConfig({ validationThreshold: 1.5 })).toBeNull()
    expect(parseMetaSkillConfig({ minTrajectoryCount: 0 })).toBeNull()
  })

  it('should reject non-object and array inputs', () => {
    expect(parseMetaSkillConfig(null)).toBeNull()
    expect(parseMetaSkillConfig([])).toBeNull()
    expect(parseMetaSkillConfig('string')).toBeNull()
  })
})

describe('redactText', () => {
  it('should replace credential-like fields before persistence', () => {
    expect(redactText('api_key=secret-value and password: hidden')).toEqual({
      value: '[REDACTED] and [REDACTED]', redacted: true,
    })
  })

  it('should preserve ordinary text', () => {
    expect(redactText('Summarize the product requirements')).toEqual({
      value: 'Summarize the product requirements', redacted: false,
    })
  })
})
