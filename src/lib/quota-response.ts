import { NextResponse } from 'next/server'
import { checkUsageQuota, type UsageQuotaStatus } from '@/lib/usage-quota'

export function quotaExceededResponse(
  status: UsageQuotaStatus,
  message: string
): NextResponse {
  return NextResponse.json(
    {
      error: message,
      code: 'USAGE_QUOTA_EXCEEDED',
      quota: status,
      exceeded: true,
    },
    { status: 429 }
  )
}

export async function enforceUsageQuota(session: {
  userId: string
  role: string
}): Promise<
  | { ok: true; status: UsageQuotaStatus }
  | { ok: false; response: NextResponse }
> {
  const quota = await checkUsageQuota(session.userId, session.role)
  if (!quota.ok) {
    return {
      ok: false,
      response: quotaExceededResponse(quota.status, quota.message),
    }
  }
  return { ok: true, status: quota.status }
}
