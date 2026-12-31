import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { createBackup, listBackups } from '@/lib/backup'
import { PLATFORM_VERSION } from '@/lib/version'
import { recordAudit } from '@/lib/protocol-stack/audit-log'
import { resolveClientIp } from '@/lib/client-ip'

export const dynamic = 'force-dynamic'

// GET /api/system/backups — 列出备份（仅 admin）
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '权限不足，仅管理员可访问' }, { status: 403 })
  }

  try {
    const backups = await listBackups()
    return NextResponse.json({ backups })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}

// POST /api/system/backups — 立即创建一份备份（仅 admin）
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '权限不足，仅管理员可创建备份' }, { status: 403 })
  }

  try {
    const result = await createBackup(PLATFORM_VERSION)
    await recordAudit({
      action: 'backup.create',
      userId: session.userId,
      resource: result.name,
      details: { size: result.size, fileCount: result.manifest.fileCount },
      ipAddress: resolveClientIp(req),
      userAgent: req.headers.get('user-agent') || '',
    })
    return NextResponse.json({ backup: result }, { status: 201 })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
