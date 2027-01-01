export const SETTINGS_TABS = [
  'system',
  'plugins',
  'platform',
  'circuit-breaker',
  'audit',
  'billing',
  'payment-setup',
] as const

export type SettingsTab = (typeof SETTINGS_TABS)[number]

export function isSettingsTab(value: string | null): value is SettingsTab {
  return value !== null && (SETTINGS_TABS as readonly string[]).includes(value)
}

export function readSettingsTab(search: string): SettingsTab {
  try {
    const tab = new URLSearchParams(search).get('tab')
    return isSettingsTab(tab) ? tab : 'system'
  } catch {
    return 'system'
  }
}

export function readInitialSettingsTab(): SettingsTab {
  if (typeof window === 'undefined') return 'system'
  return readSettingsTab(window.location.search)
}

export function updateSettingsTabSearch(search: string, tab: SettingsTab): string {
  const params = new URLSearchParams(search)
  if (tab === 'system') params.delete('tab')
  else params.set('tab', tab)
  const query = params.toString()
  return query ? `?${query}` : ''
}
