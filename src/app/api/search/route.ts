import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { rateLimit } from '@/lib/rate-limit'

export const dynamic = 'force-dynamic'

// 统一搜索接口：跨智能体、任务、论文、资讯、会话五类资源
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const limited = await rateLimit(`search:${session.userId}`, { max: 60, windowMs: 60_000 })
  if (limited) return limited
  const rawQuery = req.nextUrl.searchParams.get('q')?.trim() ?? ''
  if (!rawQuery) {
    return NextResponse.json({ agents: [], tasks: [], papers: [], news: [], conversations: [] })
  }
  // 超长关键词没有搜索价值，沿用历史行为静默截断，避免前端命令面板报错。
  const q = rawQuery.slice(0, 100)
  const keyword = q.toLowerCase()
  const agentVisibility = session.role === 'admin'
    ? {}
    : { OR: [{ createdBy: session.userId }, { createdBy: '' }] }
  const taskVisibility = session.role === 'admin'
    ? {}
    : { OR: [{ createdBy: session.userId }, { createdBy: '' }] }
  // 并发查询各类资源
  const [agents, tasks, papers, news, conversations] = await Promise.all([
    db.agent.findMany({
      where: {
        ...(session.role === 'admin'
          ? {
              OR: [
                { name: { contains: keyword } },
                { description: { contains: keyword } },
                { capabilities: { contains: keyword } },
                { tags: { contains: keyword } },
              ],
            }
          : { AND: [agentVisibility, {
              OR: [
                { name: { contains: keyword } },
                { description: { contains: keyword } },
                { capabilities: { contains: keyword } },
                { tags: { contains: keyword } },
              ],
            }] }),
      },
      take: 6,
      orderBy: { updatedAt: 'desc' },
      // 不下发 successRate / totalRuns：这两个字段在库里是创建时的写死值（95.0 / 0），
      // 真实统计见 GET /api/agents 与 /api/agents/[id]/stats。
      select: { id: true, name: true, description: true, type: true, status: true, model: true },
    }),
    db.task.findMany({
      where: {
        ...(session.role === 'admin'
          ? {
              OR: [
                { title: { contains: keyword } },
                { description: { contains: keyword } },
              ],
            }
          : { AND: [taskVisibility, {
              OR: [
                { title: { contains: keyword } },
                { description: { contains: keyword } },
              ],
            }] }),
      },
      take: 6,
      orderBy: { updatedAt: 'desc' },
      include: { agent: { select: { name: true, type: true } } },
    }),
    db.paper.findMany({
      where: {
        OR: [
          { title: { contains: keyword } },
          { abstract: { contains: keyword } },
          { authors: { contains: keyword } },
          { tags: { contains: keyword } },
        ],
      },
      take: 5,
      orderBy: { fetchedAt: 'desc' },
      select: { id: true, title: true, authors: true, url: true, tags: true, publishedAt: true },
    }),
    db.newsArticle.findMany({
      where: {
        OR: [
          { title: { contains: keyword } },
          { snippet: { contains: keyword } },
          { source: { contains: keyword } },
        ],
      },
      take: 5,
      orderBy: { fetchedAt: 'desc' },
      select: { id: true, title: true, snippet: true, source: true, url: true, category: true, publishedAt: true },
    }),
    db.conversation.findMany({
      where: {
        ...(session.role === 'admin'
          ? {
              OR: [
                { title: { contains: keyword } },
                { agent: { name: { contains: keyword } } },
                { messages: { some: { content: { contains: keyword } } } },
              ],
            }
          : { AND: [
              { OR: [{ createdBy: session.userId }, { createdBy: '' }] },
              {
                OR: [
                  { title: { contains: keyword } },
                  { agent: { name: { contains: keyword } } },
                  { messages: { some: { content: { contains: keyword } } } },
                ],
              },
            ] }),
      },
      take: 5,
      orderBy: { updatedAt: 'desc' },
      include: {
        agent: { select: { name: true, type: true } },
        _count: { select: { messages: true } },
        messages: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { id: true, role: true, content: true, createdAt: true },
        },
      },
    }),
  ])

  return NextResponse.json({ agents, tasks, papers, news, conversations })
}
