export const SETTINGS_TABS = [
  'system',
  'models',
  'plugins',
  'platform',
  'circuit-breaker',
  'audit',
  'billing',
  'payment-setup',
] as const

export type SettingsTab = (typeof SETTINGS_TABS)[number]

// 仅管理员可见的设置分区；后端接口本身也已收紧，这里只是 UI 入口对齐。
export const ADMIN_ONLY_SETTINGS_TABS: readonly SettingsTab[] = [
  'circuit-breaker',
  'audit',
  'payment-setup',
]

const SETTINGS_TAB_ALIASES: Record<string, SettingsTab> = {
  provider: 'models',
  providers: 'models',
  model: 'models',
}

export function normalizeSettingsTab(value: string | null): SettingsTab | null {
  if (!value) return null
  if (isSettingsTab(value)) return value
  return SETTINGS_TAB_ALIASES[value] ?? null
}

export function isSettingsTab(value: string | null): value is SettingsTab {
  return value !== null && (SETTINGS_TABS as readonly string[]).includes(value)
}

export function isAdminOnlySettingsTab(tab: SettingsTab): boolean {
  return ADMIN_ONLY_SETTINGS_TABS.includes(tab)
}

export function visibleSettingsTabs(role: string | null): SettingsTab[] {
  if (role === 'admin') return [...SETTINGS_TABS]
  return SETTINGS_TABS.filter((tab) => !isAdminOnlySettingsTab(tab))
}

export function readSettingsTab(search: string): SettingsTab {
  try {
    const tab = new URLSearchParams(search).get('tab')
    return normalizeSettingsTab(tab) ?? 'system'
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
