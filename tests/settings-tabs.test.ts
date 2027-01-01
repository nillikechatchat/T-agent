import { describe, expect, it } from 'vitest'
import {
  isSettingsTab,
  normalizeSettingsTab,
  readSettingsTab,
  updateSettingsTabSearch,
} from '@/lib/settings-tabs'

describe('settings tab deep links', () => {
  it('accepts only known settings tabs', () => {
    expect(isSettingsTab('audit')).toBe(true)
    expect(isSettingsTab('models')).toBe(true)
    expect(isSettingsTab('payment-setup')).toBe(true)
    expect(isSettingsTab('unknown')).toBe(false)
    expect(isSettingsTab(null)).toBe(false)
  })

  it('reads a tab from the query string and falls back to system', () => {
    expect(readSettingsTab('?view=settings&tab=billing')).toBe('billing')
    expect(readSettingsTab('?tab=provider')).toBe('models')
    expect(readSettingsTab('?tab=not-a-tab')).toBe('system')
    expect(readSettingsTab('')).toBe('system')
  })

  it('normalizes legacy provider aliases to the model tab', () => {
    expect(normalizeSettingsTab('provider')).toBe('models')
    expect(normalizeSettingsTab('providers')).toBe('models')
    expect(normalizeSettingsTab('unknown')).toBeNull()
  })

  it('updates the query string while preserving other params', () => {
    expect(updateSettingsTabSearch('?view=settings', 'audit')).toBe(
      '?view=settings&tab=audit'
    )
    expect(updateSettingsTabSearch('?view=settings&tab=audit', 'system')).toBe(
      '?view=settings'
    )
    expect(updateSettingsTabSearch('', 'billing')).toBe('?tab=billing')
  })
})
