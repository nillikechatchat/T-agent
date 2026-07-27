import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { encryptApiKey } from '@/lib/crypto'

export const dynamic = 'force-dynamic'

async function authorizeAgent(agentId: string, userId: string, role: string) {
  const agent = await db.agent.findUnique({ where: { id: agentId }, select: { createdBy: true } })
  if (!agent) return NextResponse.json({ error: '智能体不存在' }, { status: 404 })
  if (role !== 'admin' && agent.createdBy !== userId && agent.createdBy !== '') {
    return NextResponse.json({ error: '无权访问该智能体的沙箱配置' }, { status: 403 })
  }
  return null
}

function serializeConfig(config: {
  agentId: string
  provider: string
  e2bApiKey?: string | null
  e2bTemplate: string
  maxTimeout: number
  allowNetwork: boolean
}) {
  return {
    agentId: config.agentId,
    provider: config.provider,
    hasE2bApiKey: Boolean(config.e2bApiKey),
    e2bTemplate: config.e2bTemplate,
    maxTimeout: config.maxTimeout,
    allowNetwork: config.allowNetwork,
  }
}

export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const agentId = req.nextUrl.searchParams.get('agentId')
  if (!agentId) {
    return NextResponse.json({ error: 'agentId is required' }, { status: 400 })
  }
  const authorizationError = await authorizeAgent(agentId, session.userId, session.role)
  if (authorizationError) return authorizationError

  const config = await db.sandboxConfig.findUnique({ where: { agentId } })
  return NextResponse.json(config
    ? serializeConfig(config)
    : { agentId, provider: 'auto', hasE2bApiKey: false, e2bTemplate: 'base', maxTimeout: 300000, allowNetwork: false })
}

export async function PUT(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const agentId = req.nextUrl.searchParams.get('agentId')
  if (!agentId) {
    return NextResponse.json({ error: 'agentId is required' }, { status: 400 })
  }
  const authorizationError = await authorizeAgent(agentId, session.userId, session.role)
  if (authorizationError) return authorizationError

  const body = await req.json()
  const { provider, e2bApiKey, e2bTemplate, maxTimeout, allowNetwork } = body

  const config = await db.sandboxConfig.upsert({
    where: { agentId },
    create: {
      agentId,
      provider: provider || 'auto',
      e2bApiKey: e2bApiKey ? encryptApiKey(e2bApiKey) : null,
      e2bTemplate: e2bTemplate || 'base',
      maxTimeout: maxTimeout || 300000,
      allowNetwork: allowNetwork || false,
    },
    update: {
      provider: provider || 'auto',
      ...(e2bApiKey !== undefined ? { e2bApiKey: e2bApiKey ? encryptApiKey(e2bApiKey) : null } : {}),
      ...(e2bTemplate !== undefined ? { e2bTemplate } : {}),
      ...(maxTimeout !== undefined ? { maxTimeout } : {}),
      ...(allowNetwork !== undefined ? { allowNetwork } : {}),
    },
  })

  return NextResponse.json(serializeConfig(config))
}
