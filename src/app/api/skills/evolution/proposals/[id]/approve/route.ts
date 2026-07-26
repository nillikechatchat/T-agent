import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireSession(req)
    const { id } = await params

    const proposal = await db.skillProposal.findUnique({ where: { id } })
    if (!proposal) return Response.json({ error: '提案不存在' }, { status: 404 })
    if (proposal.status !== 'pending') return Response.json({ error: '提案已处理' }, { status: 400 })

    const existing = await db.skill.findFirst({ where: { name: proposal.name } })
    if (existing) {
      const versionParts = existing.version.split('.').map(Number)
      versionParts[2] = (versionParts[2] || 0) + 1
      const newVersion = versionParts.join('.')
      await db.skill.update({
        where: { id: existing.id },
        data: {
          description: proposal.description,
          content: proposal.content,
          category: proposal.category,
          version: newVersion,
        },
      })
    } else {
      await db.skill.create({
        data: {
          name: proposal.name,
          description: proposal.description,
          content: proposal.content,
          category: proposal.category,
          tags: proposal.changeSummary,
          tools: '[]',
          enabled: true,
          version: '1.0.0',
          isBuiltin: false,
        },
      })
    }

    await db.skillProposal.update({ where: { id }, data: { status: 'approved' } })

    return Response.json({ ok: true, action: existing ? 'updated' : 'created', name: proposal.name })
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 })
  }
}
