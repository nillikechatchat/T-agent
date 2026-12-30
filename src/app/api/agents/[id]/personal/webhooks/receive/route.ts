import { NextRequest, NextResponse } from 'next/server'
import { receiveWebhook, WEBHOOK_MAX_BYTES } from '@/lib/personal-webhooks'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const declaredLength = Number(req.headers.get('content-length') || 0)
  if (Number.isFinite(declaredLength) && declaredLength > WEBHOOK_MAX_BYTES) {
    return NextResponse.json({ error: '请求体过大' }, { status: 413 })
  }
  const rawBody = await req.text()
  if (rawBody.length > WEBHOOK_MAX_BYTES) {
    return NextResponse.json({ error: '请求体过大' }, { status: 413 })
  }
  const signature = req.headers.get('x-tagent-signature') || req.headers.get('x-webhook-signature') || ''
  const result = await receiveWebhook(id, rawBody, signature)
  if (result.status === 'ok') {
    return NextResponse.json({ ok: true, receipt: result.receipt })
  }
  const status = result.status === 'rate_limited'
    ? 429
    : result.status === 'invalid_payload'
      ? 400
      : result.status === 'no_secret'
        ? 404
        : 401
  return NextResponse.json({ error: result.error }, { status })
}
