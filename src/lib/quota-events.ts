export interface QuotaSnapshot {
  enabled: boolean
  unlimited: boolean
  tokensUsed: number
  tokensLimit: number
  costUsed: number
  costLimit: number
  resetAt: string
  planId?: string | null
  planName?: string | null
  monthlyTokensUsed?: number
  monthlyTokenLimit?: number
}

export interface QuotaExceededDetail {
  message: string
  quota?: QuotaSnapshot
  source?: string
}

export const QUOTA_EXCEEDED_EVENT = 'tagent:quota-exceeded'

export function dispatchQuotaExceeded(detail: QuotaExceededDetail): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(
    new CustomEvent<QuotaExceededDetail>(QUOTA_EXCEEDED_EVENT, { detail })
  )
}
