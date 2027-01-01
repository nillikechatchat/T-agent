import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { isProviderConfigured } from '@/lib/llm'

export const dynamic = 'force-dynamic'

const ACTIVATION_KEY = 'onboarding.activation'
const ACTIVATION_STEPS_KEY = 'onboarding.activationSteps'

async function readActivationState(userId: string) {
  const [pref, conversation, personalAgent] = await Promise.all([
    db.userPreference.findUnique({
      where: { userId_key: { userId, key: ACTIVATION_KEY } },
    }),
    db.conversation.findFirst({
      where: { createdBy: userId },
      select: { id: true },
    }),
    db.agent.findFirst({
      where: { createdBy: userId, type: 'personal' },
      select: { id: true },
    }),
  ])
  const dismissed = pref?.value === 'dismissed'
  const completed = pref?.value === 'completed'

  const providerConfigured = await isProviderConfigured('custom').catch(() => false)

  const steps = {
    conversation: Boolean(conversation),
    personal: Boolean(personalAgent),
    provider: providerConfigured,
  }
  return {
    completed,
    dismissed,
    hasConversation: steps.conversation,
    hasPersonalAgent: steps.personal,
    hasModelProvider: steps.provider,
    steps,
  }
}

export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const activation = await readActivationState(session.userId)
  return NextResponse.json({ activation })
}

export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const body = await req.json().catch(() => null) as {
    action?: string
    step?: string
  } | null

  if (body?.action === 'dismiss') {
    await db.userPreference.upsert({
      where: { userId_key: { userId: session.userId, key: ACTIVATION_KEY } },
      create: { userId: session.userId, key: ACTIVATION_KEY, value: 'dismissed' },
      update: { value: 'dismissed' },
    })
    const activation = await readActivationState(session.userId)
    return NextResponse.json({ activation })
  }

  const allowedSteps = ['conversation', 'personal', 'provider'] as const
  if (!body?.step || !(allowedSteps as readonly string[]).includes(body.step)) {
    return NextResponse.json({ error: 'action 或 step 参数无效' }, { status: 400 })
  }

  await db.userPreference.upsert({
    where: { userId_key: { userId: session.userId, key: ACTIVATION_STEPS_KEY } },
    create: { userId: session.userId, key: ACTIVATION_STEPS_KEY, value: JSON.stringify([body.step]) },
    update: {},
  })

  const activation = await readActivationState(session.userId)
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
