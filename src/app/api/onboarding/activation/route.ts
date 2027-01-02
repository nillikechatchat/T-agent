import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { isProviderConfigured } from '@/lib/llm'
import { getBillingPlans } from '@/lib/billing'
import { getSubscription, listTrialConversionAlerts } from '@/lib/payments'
import { resolveUpgradeHint } from '@/lib/upgrade-hints'
import { checkUsageQuota } from '@/lib/usage-quota'
import { readJsonBody } from '@/lib/json-body'

const MAX_BODY_BYTES = 64 * 1024

export const dynamic = 'force-dynamic'

const ACTIVATION_KEY = 'onboarding.activation'
const ACTIVATION_STEPS_KEY = 'onboarding.activationSteps'

async function readActivationState(userId: string, role: string) {
  const [pref, conversation, personalAgent, providerConfigured, providerRecord, plans, subscription, trialAlerts, quotaPref, quotaCheck] = await Promise.all([
    db.userPreference.findUnique({
      where: { userId_key: { userId, key: ACTIVATION_KEY } },
    }),
    db.conversation.findFirst({
      where: { createdBy: userId },
      select: { id: true },
    }),
    db.agent.findFirst({
      where: { type: 'personal', OR: [{ createdBy: userId }, { createdBy: '' }] },
      select: { id: true },
    }),
    isProviderConfigured('custom').catch(() => false),
    db.customProvider.findFirst({
      where: { enabled: true },
      orderBy: { createdAt: 'desc' },
      select: { name: true },
    }).catch(() => null),
    Promise.resolve().then(() => getBillingPlans()).catch(() => []),
    getSubscription(userId).catch(() => null),
    listTrialConversionAlerts().catch(() => []),
    db.userPreference.findUnique({
      where: { userId_key: { userId, key: 'billing.plan' } },
    }).catch(() => null),
    checkUsageQuota(userId, role).catch(() => null),
  ])
  const dismissed = pref?.value === 'dismissed'
  const completed = pref?.value === 'completed'

  const hint = resolveUpgradeHint({
    role: 'user',
    quota: null,
    subscription,
    plans,
    trialExpired: trialAlerts.some((alert) => alert.userId === userId && alert.isExpired),
    trialEndsAt: trialAlerts.find((alert) => alert.userId === userId)?.trialEndsAt ?? null,
  })
  const currentPlanId = quotaPref?.value || subscription?.planId
  const hasPaidPlan = plans.some((plan) =>
    (plan.priceCny ?? 0) > 0 && plan.id === currentPlanId
  )
  const quota = quotaCheck?.status ?? null
  const hasModelActivity = Boolean(
    quota && (
      quota.tokensUsed > 0 ||
      quota.costUsed > 0 ||
      (quota.monthlyTokensUsed ?? 0) > 0
    )
  )

  const steps = {
    conversation: Boolean(conversation),
    personal: Boolean(personalAgent),
    provider: providerConfigured || Boolean(hint) || hasPaidPlan || hasModelActivity,
  }
  return {
    completed,
    dismissed,
    hasConversation: steps.conversation,
    hasPersonalAgent: steps.personal,
    hasModelProvider: steps.provider,
    modelProviderName: providerRecord?.name ?? null,
    steps,
  }
}

export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const activation = await readActivationState(session.userId, session.role)
  return NextResponse.json({ activation })
}

export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const parsed = await readJsonBody(req, MAX_BODY_BYTES)
  if (!parsed.ok) return parsed.response
  const body = parsed.body as {
    action?: string
    step?: string
  } | null

  if (body?.action === 'dismiss' || body?.action === 'restore') {
    const nextValue = body.action === 'dismiss' ? 'dismissed' : 'active'
    await db.userPreference.upsert({
      where: { userId_key: { userId: session.userId, key: ACTIVATION_KEY } },
      create: { userId: session.userId, key: ACTIVATION_KEY, value: nextValue },
      update: { value: nextValue },
    })
    const activation = await readActivationState(session.userId, session.role)
    return NextResponse.json({ activation })
  }

  const allowedSteps = ['conversation', 'personal', 'provider'] as const
  if (!body?.step || !(allowedSteps as readonly string[]).includes(body.step)) {
    return NextResponse.json({ error: 'action 或 step 参数无效' }, { status: 400 })
  }

  const stepsPref = await db.userPreference.findUnique({
    where: { userId_key: { userId: session.userId, key: ACTIVATION_STEPS_KEY } },
  })
  let recordedSteps: string[] = []
  if (stepsPref?.value) {
    try {
      const parsed = JSON.parse(stepsPref.value)
      if (Array.isArray(parsed)) {
        recordedSteps = parsed.filter((step): step is string =>
          typeof step === 'string' && (allowedSteps as readonly string[]).includes(step),
        )
      }
    } catch {
      recordedSteps = []
    }
  }
  if (!recordedSteps.includes(body.step)) recordedSteps.push(body.step)
  const nextValue = JSON.stringify(recordedSteps)
  if (stepsPref?.value !== nextValue) {
    await db.userPreference.upsert({
      where: { userId_key: { userId: session.userId, key: ACTIVATION_STEPS_KEY } },
      create: { userId: session.userId, key: ACTIVATION_STEPS_KEY, value: nextValue },
      update: { value: nextValue },
    })
  }

  const activation = await readActivationState(session.userId, session.role)
  const allDone = Object.values(activation.steps).every(Boolean)
  if (allDone) {
    await db.userPreference.upsert({
      where: { userId_key: { userId: session.userId, key: ACTIVATION_KEY } },
      create: { userId: session.userId, key: ACTIVATION_KEY, value: 'completed' },
      update: { value: 'completed' },
    })
    activation.completed = true
  }
  return NextResponse.json({ activation })
}
