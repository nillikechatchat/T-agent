import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { deleteBackup, isValidBackupName, readBackupFile } from '@/lib/backup'
import { recordAudit } from '@/lib/protocol-stack/audit-log'
import { resolveClientIp } from '@/lib/client-ip'

export const dynamic = 'force-dynamic'

// GET /api/system/backups/[name] — 下载备份归档（仅 admin）
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ name: string }> }
) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '权限不足，仅管理员可下载备份' }, { status: 403 })
  }

  const { name } = await params
  if (!isValidBackupName(name)) {
    return NextResponse.json({ error: '非法的备份文件名' }, { status: 400 })
  }

  try {
    const data = await readBackupFile(name)
    await recordAudit({
      action: 'backup.download',
      userId: session.userId,
      resource: name,
      details: { size: data.length },
      ipAddress: resolveClientIp(req),
      userAgent: req.headers.get('user-agent') || '',
    })
    return new NextResponse(new Uint8Array(data), {
      status: 200,
      headers: {
        'Content-Type': 'application/gzip',
        'Content-Disposition': `attachment; filename="${name}"`,
        'Content-Length': String(data.length),
        'Cache-Control': 'no-store',
      },
    })
  } catch {
    return NextResponse.json({ error: '备份文件不存在' }, { status: 404 })
  }
}

// DELETE /api/system/backups/[name] — 删除备份（仅 admin）
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ name: string }> }
) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '权限不足，仅管理员可删除备份' }, { status: 403 })
  }

  const { name } = await params
  if (!isValidBackupName(name)) {
    return NextResponse.json({ error: '非法的备份文件名' }, { status: 400 })
  }

  try {
    await deleteBackup(name)
    await recordAudit({
      action: 'backup.delete',
      userId: session.userId,
      resource: name,
      ipAddress: resolveClientIp(req),
      userAgent: req.headers.get('user-agent') || '',
    })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
