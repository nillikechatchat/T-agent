export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
}

export function isStandaloneDisplay(): boolean {
  if (typeof window === 'undefined') return false
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  )
}

export function supportsServiceWorker(): boolean {
  return typeof navigator !== 'undefined' && 'serviceWorker' in navigator
}

export function getPwaInstallState(
  promptAvailable: boolean,
  standalone = isStandaloneDisplay()
): 'installed' | 'available' | 'unavailable' {
  if (standalone) return 'installed'
  return promptAvailable ? 'available' : 'unavailable'
}

export function registerPwaServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!supportsServiceWorker()) return Promise.resolve(null)
  return navigator.serviceWorker
    .register('/sw.js', { scope: '/' })
    .catch(() => null)
}
