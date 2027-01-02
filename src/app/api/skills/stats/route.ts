import { NextRequest } from 'next/server'
import { logger } from '@/lib/logger'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'

export async function GET(req: NextRequest) {
  try {
    await requireSession(req)
    const skills = await db.skill.findMany({
      orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
    })

    const byCategory = new Map<string, number>()
    for (const s of skills) {
      byCategory.set(s.category, (byCategory.get(s.category) || 0) + 1)
    }

    return Response.json({
      stats: {
        total: skills.length,
        enabled: skills.filter((s) => s.enabled).length,
        disabled: skills.filter((s) => !s.enabled).length,
        builtin: skills.filter((s) => s.isBuiltin).length,
        custom: skills.filter((s) => !s.isBuiltin).length,
        byCategory: Array.from(byCategory.entries()).map(([category, count]) => ({ category, count })),
        recentlyUpdated: skills.slice(0, 5).map((s) => ({
          id: s.id,
          name: s.name,
          description: s.description,
          category: s.category,
          enabled: s.enabled,
          version: s.version,
          isBuiltin: s.isBuiltin,
          updatedAt: s.updatedAt?.toISOString(),
        })),
      },
    })
  } catch (e) {
    logger.error('获取技能统计失败', { error: e instanceof Error ? e.message : String(e) })
    return Response.json({ error: '获取技能统计失败' }, { status: 500 })
  }
}
