import { describe, expect, it } from 'vitest'
import { getPwaInstallState, supportsServiceWorker } from '@/lib/pwa'

describe('pwa install state', () => {
  it('prefers installed mode over a stale install prompt', () => {
    expect(getPwaInstallState(true, true)).toBe('installed')
    expect(getPwaInstallState(false, true)).toBe('installed')
  })

  it('exposes install availability only when the browser prompt is ready', () => {
    expect(getPwaInstallState(true, false)).toBe('available')
    expect(getPwaInstallState(false, false)).toBe('unavailable')
  })

  it('reports service worker support safely outside the browser', () => {
    expect(supportsServiceWorker()).toBe(false)
  })
})
