'use client'

import { useEffect, useState } from 'react'
import { api } from '@/lib/api'

export type CurrentUserIdentity = { id: string; role: string }

export function useCurrentUser(): CurrentUserIdentity | null {
  const [user, setUser] = useState<CurrentUserIdentity | null>(null)

  useEffect(() => {
    let active = true
    api<{ user: CurrentUserIdentity }>('/api/auth/me')
      .then((data) => {
        if (active) setUser({ id: data.user.id, role: data.user.role })
      })
      .catch(() => {})
    return () => { active = false }
  }, [])

  return user
}

export function useCurrentUserRole(): string | null {
  return useCurrentUser()?.role ?? null
}
