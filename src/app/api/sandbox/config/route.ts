import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { encryptApiKey } from '@/lib/crypto'
import { readJsonBody } from '@/lib/json-body'

const MAX_BODY_BYTES = 64 * 1024

export const dynamic = 'force-dynamic'

const SANDBOX_PROVIDERS = ['auto', 'firecracker', 'docker', 'local'] as const
const MAX_SANDBOX_TIMEOUT_MS = 30 * 60 * 1000
const MAX_PATH_LENGTH = 500
const MAX_USERNAME_LENGTH = 64
const MAX_PASSWORD_LENGTH = 256

function invalid(message: string) {
  return NextResponse.json({ error: message }, { status: 400 })
}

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

  const parsed = await readJsonBody(req, MAX_BODY_BYTES)
  if (!parsed.ok) return parsed.response
  const body = parsed.body
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return invalid('请求体格式错误')
  }
  const { provider, firecrackerKernelPath, firecrackerRootfsPath, firecrackerVmUser, firecrackerVmPassword, maxTimeout, allowNetwork } = body
  const providerValue = typeof provider === 'string' ? provider : undefined
  const kernelPath = typeof firecrackerKernelPath === 'string' ? firecrackerKernelPath : undefined
  const rootfsPath = typeof firecrackerRootfsPath === 'string' ? firecrackerRootfsPath : undefined
  const vmUser = typeof firecrackerVmUser === 'string' ? firecrackerVmUser : undefined
  const vmPassword = typeof firecrackerVmPassword === 'string' ? firecrackerVmPassword : undefined
  const timeout = typeof maxTimeout === 'number' ? maxTimeout : undefined
  const network = typeof allowNetwork === 'boolean' ? allowNetwork : undefined

  if (providerValue !== undefined && !(SANDBOX_PROVIDERS as readonly string[]).includes(providerValue)) {
    return invalid('provider 非法')
  }
  if (provider !== undefined && providerValue === undefined) return invalid('provider 必须是字符串')
  if (firecrackerKernelPath !== undefined && kernelPath === undefined) return invalid('firecrackerKernelPath 必须是字符串')
  if (firecrackerRootfsPath !== undefined && rootfsPath === undefined) return invalid('firecrackerRootfsPath 必须是字符串')
  if (firecrackerVmUser !== undefined && vmUser === undefined) return invalid('firecrackerVmUser 必须是字符串')
  if (firecrackerVmPassword !== undefined && vmPassword === undefined) return invalid('firecrackerVmPassword 必须是字符串')
  if (timeout !== undefined && (!Number.isFinite(timeout) || timeout < 1_000 || timeout > MAX_SANDBOX_TIMEOUT_MS)) {
    return invalid(`maxTimeout 必须是 1000-${MAX_SANDBOX_TIMEOUT_MS} 毫秒之间的数字`)
  }
  for (const [field, value, max] of [
    ['firecrackerKernelPath', kernelPath, MAX_PATH_LENGTH],
    ['firecrackerRootfsPath', rootfsPath, MAX_PATH_LENGTH],
    ['firecrackerVmUser', vmUser, MAX_USERNAME_LENGTH],
    ['firecrackerVmPassword', vmPassword, MAX_PASSWORD_LENGTH],
  ] as const) {
    if (value !== undefined && value.length > max) {
      return invalid(`${field} 不能超过 ${max} 字`)
    }
  }
  if (maxTimeout !== undefined && timeout === undefined) return invalid('maxTimeout 必须是数字')
  if (allowNetwork !== undefined && network === undefined) return invalid('allowNetwork 必须是布尔值')
  if (network === true && session.role !== 'admin') {
    return NextResponse.json({ error: '仅管理员可为智能体开启沙箱网络访问' }, { status: 403 })
  }

  const config = await db.sandboxConfig.upsert({
    where: { agentId },
    create: {
      agentId,
      provider: providerValue || 'auto',
      firecrackerKernelPath: kernelPath || null,
      firecrackerRootfsPath: rootfsPath || null,
      firecrackerVmUser: vmUser || 'root',
      firecrackerVmPassword: vmPassword ? encryptApiKey(vmPassword) : null,
      maxTimeout: timeout ?? 300000,
      allowNetwork: network ?? false,
    },
    update: {
      ...(providerValue !== undefined ? { provider: providerValue } : {}),
      ...(firecrackerKernelPath !== undefined ? { firecrackerKernelPath: kernelPath || null } : {}),
      ...(firecrackerRootfsPath !== undefined ? { firecrackerRootfsPath: rootfsPath || null } : {}),
      ...(vmUser !== undefined ? { firecrackerVmUser: vmUser } : {}),
      ...(firecrackerVmPassword !== undefined ? { firecrackerVmPassword: vmPassword ? encryptApiKey(vmPassword) : null } : {}),
      ...(timeout !== undefined ? { maxTimeout: timeout } : {}),
      ...(network !== undefined ? { allowNetwork: network } : {}),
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
