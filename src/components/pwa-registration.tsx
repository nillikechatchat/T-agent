'use client'

import { useEffect } from 'react'
import { registerPwaServiceWorker } from '@/lib/pwa'

export function PwaRegistration() {
  useEffect(() => {
    void registerPwaServiceWorker()
  }, [])
  return null
}
