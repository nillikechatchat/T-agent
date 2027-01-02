import { describe, expect, it } from 'vitest'
import {
  isAdminOnlySettingsTab,
  isSettingsTab,
  normalizeSettingsTab,
  readSettingsTab,
  updateSettingsTabSearch,
  visibleSettingsTabs,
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

  it('marks admin-only tabs and hides them for non-admin roles', () => {
    expect(isAdminOnlySettingsTab('circuit-breaker')).toBe(true)
    expect(isAdminOnlySettingsTab('audit')).toBe(true)
    expect(isAdminOnlySettingsTab('payment-setup')).toBe(true)
    expect(isAdminOnlySettingsTab('system')).toBe(false)
    expect(isAdminOnlySettingsTab('billing')).toBe(false)

    expect(visibleSettingsTabs('admin')).toContain('audit')
    expect(visibleSettingsTabs('admin')).toContain('payment-setup')
    const nonAdmin = visibleSettingsTabs('user')
    expect(nonAdmin).not.toContain('circuit-breaker')
    expect(nonAdmin).not.toContain('audit')
    expect(nonAdmin).not.toContain('payment-setup')
    expect(nonAdmin).toContain('system')
    expect(nonAdmin).toContain('models')
    expect(nonAdmin).toContain('billing')
    expect(visibleSettingsTabs(null)).not.toContain('audit')
  })
})
