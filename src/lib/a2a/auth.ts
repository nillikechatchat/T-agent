import { timingSafeEqual } from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

function matchesCallerToken(token: string, allowedCallers: string): boolean {
  const candidates = allowedCallers.split(',').map((item) => item.trim()).filter(Boolean)
  if (candidates.includes('*')) return true

  return candidates.some((candidate) => {
    const candidateBuffer = Buffer.from(candidate)
    const tokenBuffer = Buffer.from(token)
    return candidateBuffer.length === tokenBuffer.length && timingSafeEqual(candidateBuffer, tokenBuffer)
  })
}

export async function authorizeA2ARequest(req: NextRequest, agentId: string) {
  const config = await db.a2AConfig.findUnique({ where: { agentId } })
  if (!config?.enabled) {
    return {
      ok: false as const,
      response: NextResponse.json({ error: 'A2A 服务未启用' }, { status: 404 }),
    }
  }

  const authorization = req.headers.get('authorization') || ''
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : ''
  if (!token || !matchesCallerToken(token, config.allowedCallers)) {
    return {
      ok: false as const,
      response: NextResponse.json({ error: 'A2A 调用方未获授权' }, { status: 401 }),
    }
  }

  return { ok: true as const, config }
}
