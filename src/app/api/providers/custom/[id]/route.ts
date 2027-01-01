import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { decryptApiKey, encryptApiKey, isModelProviderUrlSafe } from '@/lib/crypto'
import { requireSession } from '@/lib/session-guard'
import { invalidateProviderApiKeyCache } from '@/lib/provider-config-cache'
import { invalidateModelPricingCache } from '@/lib/models'
import { withApiMetrics } from '@/lib/api-response-metrics'
import { readJsonBody } from '@/lib/json-body'
import { normalizeCustomProviderModels, validateCustomProviderInput } from '@/lib/custom-provider-input'

export const dynamic = 'force-dynamic'

const normalizeModels = normalizeCustomProviderModels

function maskKey(key: string): string {
  if (key.length <= 8) return '••••'
  return key.slice(0, 4) + '••••' + key.slice(-4)
}

// GET /api/providers/custom/[id] — 单个详情（apiKey 脱敏）
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return withApiMetrics(req, session.response)

  const { id } = await params
  const p = await db.customProvider.findUnique({ where: { id } })
  if (!p) return withApiMetrics(req, NextResponse.json({ error: '未找到' }, { status: 404 }))
  if (session.role !== 'admin' && p.createdBy !== session.userId && p.createdBy !== '') {
    return withApiMetrics(req, NextResponse.json({ error: '无权查看' }, { status: 403 }))
  }
  return withApiMetrics(req, NextResponse.json({
    provider: {
      id: p.id,
      name: p.name,
      baseUrl: p.baseUrl,
      apiKeyMasked: p.apiKey ? maskKey(decryptApiKey(p.apiKey)) : '',
      apiKeyConfigured: !!p.apiKey,
      createdBy: p.createdBy,
      models: normalizeModels(JSON.parse(p.models || '[]')),
      enabled: p.enabled,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    },
  }))
}

// PATCH /api/providers/custom/[id] — 更新
// apiKey: 空字符串=不修改, "__CLEAR__"=清空, 非空=更新
// models 支持 [{ id, name, inputPrice?, outputPrice? }]，价格为元/百万 token
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return withApiMetrics(req, session.response)

  const { id } = await params
  const parsed = await readJsonBody<unknown>(req)
  if (!parsed.ok) return withApiMetrics(req, parsed.response)
  const validated = validateCustomProviderInput(parsed.body)
  if (!validated.ok) return withApiMetrics(req, NextResponse.json({ error: validated.error }, { status: 400 }))
  const body = validated.value
  const existing = await db.customProvider.findUnique({ where: { id } })
  if (!existing) return withApiMetrics(req, NextResponse.json({ error: '未找到' }, { status: 404 }))
  if (session.role !== 'admin' && existing.createdBy !== session.userId) {
    return withApiMetrics(req, NextResponse.json({ error: '无权修改' }, { status: 403 }))
  }

  const data: Record<string, unknown> = {}
  if (body.name !== undefined) data.name = body.name
  if (body.baseUrl !== undefined) {
    if (!body.baseUrl || !isModelProviderUrlSafe(body.baseUrl)) {
      return withApiMetrics(req, NextResponse.json({ error: 'baseUrl 不安全：仅支持 HTTP(S)，且禁止云元数据地址' }, { status: 400 }))
    }
    data.baseUrl = body.baseUrl
  }
  if (body.enabled !== undefined) data.enabled = body.enabled
  if (body.models !== undefined) data.models = JSON.stringify(normalizeModels(body.models))
  if (body.apiKey !== undefined) {
    if (body.apiKey === '') {
      // 不修改
    } else if (body.apiKey === '__CLEAR__') {
      data.apiKey = ''
    } else {
      data.apiKey = encryptApiKey(body.apiKey)
    }
  }

  const updated = await db.customProvider.update({ where: { id }, data })
  invalidateProviderApiKeyCache(id)
  invalidateModelPricingCache()
  return withApiMetrics(req, NextResponse.json({
    provider: {
      id: updated.id,
      name: updated.name,
      baseUrl: updated.baseUrl,
      apiKeyMasked: updated.apiKey ? maskKey(decryptApiKey(updated.apiKey)) : '',
      apiKeyConfigured: !!updated.apiKey,
      models: normalizeModels(JSON.parse(updated.models || '[]')),
      enabled: updated.enabled,
    },
  }))
}

// DELETE /api/providers/custom/[id] — 删除
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return withApiMetrics(req, session.response)

  const { id } = await params
  const existing = await db.customProvider.findUnique({ where: { id } })
  if (!existing) return withApiMetrics(req, NextResponse.json({ error: '未找到' }, { status: 404 }))
  if (session.role !== 'admin' && existing.createdBy !== session.userId) {
    return withApiMetrics(req, NextResponse.json({ error: '无权删除' }, { status: 403 }))
  }

  await db.customProvider.delete({ where: { id } })
  invalidateProviderApiKeyCache(id)
  invalidateModelPricingCache()
  return withApiMetrics(req, NextResponse.json({ ok: true }))
}
