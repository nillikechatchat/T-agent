import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { invalidateProviderConfigCache } from '@/lib/llm'

export const dynamic = 'force-dynamic'

function maskKey(key: string): string {
  if (key.length <= 8) return '••••'
  return key.slice(0, 4) + '••••' + key.slice(-4)
}

// GET /api/providers/custom/[id] — 单个详情（apiKey 脱敏）
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const p = await db.customProvider.findUnique({ where: { id } })
  if (!p) return NextResponse.json({ error: '未找到' }, { status: 404 })
  return NextResponse.json({
    provider: {
      id: p.id,
      name: p.name,
      baseUrl: p.baseUrl,
      apiKeyMasked: p.apiKey ? maskKey(p.apiKey) : '',
      apiKeyConfigured: !!p.apiKey,
      models: JSON.parse(p.models || '[]'),
      enabled: p.enabled,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    },
  })
}

// PATCH /api/providers/custom/[id] — 更新
// apiKey: 空字符串=不修改, "__CLEAR__"=清空, 非空=更新
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = await req.json()
  const existing = await db.customProvider.findUnique({ where: { id } })
  if (!existing) return NextResponse.json({ error: '未找到' }, { status: 404 })

  const data: Record<string, unknown> = {}
  if (body.name !== undefined) data.name = String(body.name)
  if (body.baseUrl !== undefined) data.baseUrl = String(body.baseUrl)
  if (body.enabled !== undefined) data.enabled = Boolean(body.enabled)
  if (body.models !== undefined) data.models = JSON.stringify(Array.isArray(body.models) ? body.models : [])
  if (body.apiKey !== undefined) {
    if (body.apiKey === '') {
      // 不修改
    } else if (body.apiKey === '__CLEAR__') {
      data.apiKey = ''
    } else {
      data.apiKey = String(body.apiKey)
    }
  }

  const updated = await db.customProvider.update({ where: { id }, data })
  invalidateProviderConfigCache()
  return NextResponse.json({
    provider: {
      id: updated.id,
      name: updated.name,
      baseUrl: updated.baseUrl,
      apiKeyMasked: updated.apiKey ? maskKey(updated.apiKey) : '',
      apiKeyConfigured: !!updated.apiKey,
      models: JSON.parse(updated.models || '[]'),
      enabled: updated.enabled,
    },
  })
}

// DELETE /api/providers/custom/[id] — 删除
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  await db.customProvider.delete({ where: { id } })
  invalidateProviderConfigCache()
  return NextResponse.json({ ok: true })
}
