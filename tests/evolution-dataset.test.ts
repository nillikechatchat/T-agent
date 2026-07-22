import { describe, expect, it } from 'vitest'
import { redactEvolutionText } from '@/lib/evolution/evaluation-dataset'

describe('redactEvolutionText', () => {
  it('should replace credential-like fields before persistence', () => {
    expect(redactEvolutionText('api_key=secret-value and password: hidden')).toEqual({
      value: '[REDACTED] and [REDACTED]', redacted: true,
    })
  })

  it('should preserve ordinary task summaries', () => {
    expect(redactEvolutionText('Summarize the product requirements')).toEqual({
      value: 'Summarize the product requirements', redacted: false,
    })
  })
})
