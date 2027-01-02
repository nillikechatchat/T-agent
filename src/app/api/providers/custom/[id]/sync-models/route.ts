import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { decryptApiKey, isModelProviderUrlSafe } from '@/lib/crypto'
import { requireSession } from '@/lib/session-guard'
import {
  discoverRemoteModels,
  mergeDiscoveredModels,
  type CustomProviderModelItem,
} from '@/lib/provider-discovery'
import { invalidateModelPricingCache } from '@/lib/models'
import { readJsonBody } from '@/lib/json-body'

const MAX_BODY_BYTES = 64 * 1024

export const dynamic = 'force-dynamic'

// POST /api/providers/custom/[id]/sync-models — 一键从远程服务商拉取并合并模型列表
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const { id } = await params
  const existing = await db.customProvider.findUnique({ where: { id } })
  if (!existing) {
    return NextResponse.json({ error: '未找到该服务商' }, { status: 404 })
  }
  if (
    session.role !== 'admin' &&
    existing.createdBy !== session.userId
  ) {
    return NextResponse.json({ error: '无权操作该服务商' }, { status: 403 })
  }
  if (!isModelProviderUrlSafe(existing.baseUrl)) {
    return NextResponse.json(
      { error: 'baseUrl 不安全：仅支持 HTTP(S)，且禁止云元数据地址' },
      { status: 400 }
    )
  }

  const parsed = await readJsonBody(req, MAX_BODY_BYTES)
  if (!parsed.ok) return parsed.response
  const body = parsed.body
  const selectedIds = Array.isArray(body.selectedIds)
    ? body.selectedIds.map(String)
    : undefined
  const dryRun = Boolean(body.dryRun)

  const apiKey = existing.apiKey ? decryptApiKey(existing.apiKey) : ''
  const discovered = await discoverRemoteModels({
    baseUrl: existing.baseUrl,
    apiKey,
  })

  if (!discovered.ok) {
    return NextResponse.json({
      ok: false,
      latencyMs: discovered.latencyMs,
      error: discovered.error || '远程模型拉取失败',
      models: [],
    })
  }

  let currentModels: CustomProviderModelItem[] = []
  try {
    currentModels = JSON.parse(existing.models || '[]')
  } catch {
    currentModels = []
  }

  const { merged, addedCount, updatedCount } = mergeDiscoveredModels(
    currentModels,
    discovered.models,
    selectedIds
  )

  if (!dryRun) {
    await db.customProvider.update({
      where: { id },
      data: { models: JSON.stringify(merged) },
    })
    invalidateModelPricingCache()
  }

  return NextResponse.json({
    ok: true,
    latencyMs: discovered.latencyMs,
    discoveredCount: discovered.models.length,
    addedCount,
    updatedCount,
    totalModels: merged.length,
    models: merged,
  })
}
