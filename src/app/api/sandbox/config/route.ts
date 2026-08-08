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
  firecrackerKernelPath?: string | null
  firecrackerRootfsPath?: string | null
  firecrackerVmUser: string
  hasFirecrackerConfig: boolean
  maxTimeout: number
  allowNetwork: boolean
}) {
  return {
    agentId: config.agentId,
    provider: config.provider,
    hasFirecrackerConfig: config.hasFirecrackerConfig,
    firecrackerKernelPath: config.firecrackerKernelPath,
    firecrackerRootfsPath: config.firecrackerRootfsPath,
    firecrackerVmUser: config.firecrackerVmUser,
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
    ? serializeConfig({
      agentId: config.agentId,
      provider: config.provider,
      firecrackerKernelPath: config.firecrackerKernelPath,
      firecrackerRootfsPath: config.firecrackerRootfsPath,
      firecrackerVmUser: config.firecrackerVmUser,
      hasFirecrackerConfig: Boolean(config.firecrackerKernelPath || config.firecrackerRootfsPath),
      maxTimeout: config.maxTimeout,
      allowNetwork: config.allowNetwork,
    })
    : {
      agentId,
      provider: 'auto',
      hasFirecrackerConfig: false,
      firecrackerKernelPath: null,
      firecrackerRootfsPath: null,
      firecrackerVmUser: 'root',
      maxTimeout: 300000,
      allowNetwork: false,
    })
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
  const { provider, firecrackerKernelPath, firecrackerRootfsPath, firecrackerVmUser, firecrackerVmPassword, maxTimeout, allowNetwork } = body

  const config = await db.sandboxConfig.upsert({
    where: { agentId },
    create: {
      agentId,
      provider: provider || 'auto',
      firecrackerKernelPath: firecrackerKernelPath || null,
      firecrackerRootfsPath: firecrackerRootfsPath || null,
      firecrackerVmUser: firecrackerVmUser || 'root',
      firecrackerVmPassword: firecrackerVmPassword ? encryptApiKey(firecrackerVmPassword) : null,
      maxTimeout: maxTimeout || 300000,
      allowNetwork: allowNetwork || false,
    },
    update: {
      ...(provider !== undefined ? { provider } : {}),
      ...(firecrackerKernelPath !== undefined ? { firecrackerKernelPath: firecrackerKernelPath || null } : {}),
      ...(firecrackerRootfsPath !== undefined ? { firecrackerRootfsPath: firecrackerRootfsPath || null } : {}),
      ...(firecrackerVmUser !== undefined ? { firecrackerVmUser } : {}),
      ...(firecrackerVmPassword !== undefined ? { firecrackerVmPassword: firecrackerVmPassword ? encryptApiKey(firecrackerVmPassword) : null } : {}),
      ...(maxTimeout !== undefined ? { maxTimeout } : {}),
      ...(allowNetwork !== undefined ? { allowNetwork } : {}),
    },
  })

  return NextResponse.json(serializeConfig({
    agentId: config.agentId,
    provider: config.provider,
    firecrackerKernelPath: config.firecrackerKernelPath,
    firecrackerRootfsPath: config.firecrackerRootfsPath,
    firecrackerVmUser: config.firecrackerVmUser,
    hasFirecrackerConfig: Boolean(config.firecrackerKernelPath || config.firecrackerRootfsPath),
    maxTimeout: config.maxTimeout,
    allowNetwork: config.allowNetwork,
  }))
}
