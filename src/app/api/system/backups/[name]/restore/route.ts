import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { isValidBackupName, restoreBackup } from '@/lib/backup'
import { PLATFORM_VERSION } from '@/lib/version'
import { recordAudit } from '@/lib/protocol-stack/audit-log'
import { resolveClientIp } from '@/lib/client-ip'
import { readJsonBody } from '@/lib/json-body'

export const dynamic = 'force-dynamic'

// POST /api/system/backups/[name]/restore — 从备份恢复（仅 admin，高危操作）
// 请求体：{ confirm: true } —— 必须显式确认
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ name: string }> }
) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '权限不足，仅管理员可恢复备份' }, { status: 403 })
  }

  const { name } = await params
  if (!isValidBackupName(name)) {
    return NextResponse.json({ error: '非法的备份文件名' }, { status: 400 })
  }

  const parsed = await readJsonBody<{ confirm?: unknown }>(req)
  if (!parsed.ok) return parsed.response
  const body = parsed.body
  if (body.confirm !== true) {
    return NextResponse.json(
      { error: '恢复会覆盖当前数据，请在请求体中传入 confirm: true 以确认' },
      { status: 400 }
    )
  }

  try {
    const result = await restoreBackup(name, PLATFORM_VERSION)
    await recordAudit({
      action: 'backup.restore',
      userId: session.userId,
      resource: name,
      details: {
        safetyBackup: result.safetyBackup,
        restoredFiles: result.restoredFiles,
        sourceCreatedAt: result.manifest.createdAt,
      },
      ipAddress: resolveClientIp(req),
      userAgent: req.headers.get('user-agent') || '',
    })
    return NextResponse.json({
      ok: true,
      ...result,
      message: `已从 ${name} 恢复。恢复前的状态已保存为 ${result.safetyBackup}。请重启服务以加载新数据库。`,
    })
  } catch {
    return NextResponse.json({ error: '恢复备份失败' }, { status: 500 })
  }
}
