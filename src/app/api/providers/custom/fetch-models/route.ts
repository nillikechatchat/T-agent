import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { decryptApiKey, isModelProviderUrlSafe } from '@/lib/crypto'
import { requireSession } from '@/lib/session-guard'
import {
  PROVIDER_PRESETS,
  discoverRemoteModels,
} from '@/lib/provider-discovery'
import { readJsonBody } from '@/lib/json-body'

const MAX_BODY_BYTES = 64 * 1024

export const dynamic = 'force-dynamic'

// GET /api/providers/custom/fetch-models — 获取主流模型服务商预设模板
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  return NextResponse.json({ presets: PROVIDER_PRESETS })
}

// POST /api/providers/custom/fetch-models — 从指定服务商 Base URL 实时拉取模型列表并测速
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const parsed = await readJsonBody(req, MAX_BODY_BYTES)
  if (!parsed.ok) return parsed.response
  const body = parsed.body
  let baseUrl = typeof body.baseUrl === 'string' ? body.baseUrl.trim() : ''
  let apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : ''
  const providerId = typeof body.providerId === 'string' ? body.providerId.trim() : ''
  if (providerId) {
    const existing = await db.customProvider.findUnique({ where: { id: providerId } })
    if (!existing) {
      return NextResponse.json({ error: '未找到该服务商' }, { status: 404 })
    }
    if (session.role !== 'admin' && existing.createdBy !== session.userId) {
      return NextResponse.json({ error: '无权操作该服务商' }, { status: 403 })
    }
  } else if (session.role !== 'admin') {
    return NextResponse.json({ error: '只有管理员或服务商所有者可以测试远程模型连接' }, { status: 403 })
  }

  if (providerId && (!baseUrl || !apiKey)) {
    const existing = await db.customProvider.findUnique({ where: { id: providerId } })
    if (existing) {
      if (!baseUrl) baseUrl = existing.baseUrl
      if (!apiKey && existing.apiKey) {
        apiKey = decryptApiKey(existing.apiKey)
      }
    }
  }

  if (!baseUrl) {
    return NextResponse.json({ error: '请填写服务商 Base URL' }, { status: 400 })
  }
  if (!isModelProviderUrlSafe(baseUrl)) {
    return NextResponse.json(
      { error: 'baseUrl 不安全：仅支持 HTTP(S)，且禁止云元数据地址' },
      { status: 400 }
    )
  }

  const result = await discoverRemoteModels({ baseUrl, apiKey })
  if (!result.ok) {
    return NextResponse.json(
      {
        ok: false,
        latencyMs: result.latencyMs,
        endpoint: result.endpoint,
        error: result.error || '拉取模型失败',
        models: [],
      },
      { status: 200 }
    )
  }

  return NextResponse.json({
    ok: true,
    latencyMs: result.latencyMs,
    endpoint: result.endpoint,
    models: result.models,
    total: result.models.length,
  })
}
