import { describe, expect, it } from 'vitest'
import { sanitizeWizardStateBody, WIZARD_FIELD_LIMITS } from '@/lib/wizard-state-input'

describe('wizard state input bounds', () => {
  it('accepts bounded valid state', () => {
    const result = sanitizeWizardStateBody({
      os: 'linux',
      agent: 'hermes',
      selectedSkills: ['deep-research', 'code-review'],
      architecture: { framework: 'nextjs', database: 'sqlite' },
    })
    expect(result.ok).toBe(true)
  })

  it('rejects oversized string fields', () => {
    expect(sanitizeWizardStateBody({ os: 'x'.repeat(WIZARD_FIELD_LIMITS.string + 1) }).ok).toBe(false)
  })

  it('rejects oversized lists and pain points', () => {
    expect(sanitizeWizardStateBody({
      selectedSkills: Array.from({ length: 51 }, (_, i) => `s${i}`),
    }).ok).toBe(false)
    expect(sanitizeWizardStateBody({
      painPoints: Array.from({ length: 31 }, () => ({ id: 'p', label: 'l', description: 'd', selected: true })),
    }).ok).toBe(false)
    expect(sanitizeWizardStateBody({
      painPoints: [{ id: 'p', label: 'l', description: 'x'.repeat(501), selected: true }],
    }).ok).toBe(false)
  })

  it('rejects oversized nested objects', () => {
    expect(sanitizeWizardStateBody({
      preferences: { note: 'x'.repeat(501) },
    }).ok).toBe(false)
  })
})
