import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { fetchAihotItems, fetchAihotSkillSupplement, parseAitopPublishedAt } from '@/lib/llm'
import { requireSession } from '@/lib/session-guard'
import { clampFeedLimit, getFeedSettings } from '@/lib/feed-settings'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

function extractTags(text: string): string {
  const tags: string[] = []
  const t = text.toLowerCase()
  if (t.includes('multi-agent') || t.includes('多智能体')) tags.push('multi-agent')
  if (t.includes('reasoning') || t.includes('推理')) tags.push('reasoning')
  if (t.includes('tool') || t.includes('工具')) tags.push('tool-use')
  if (t.includes('scaling')) tags.push('scaling')
  if (t.includes('collaboration') || t.includes('协作')) tags.push('collaboration')
  if (t.includes('memory') || t.includes('记忆')) tags.push('memory')
  if (t.includes('reflection') || t.includes('反思')) tags.push('reflection')
  if (t.includes('rag') || t.includes('retrieval')) tags.push('rag')
  return tags.join(',')
}

export async function GET(req: NextRequest) {
  // 鉴权：该端点会触发外部抓取并写库，必须登录后调用
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const refresh = req.nextUrl.searchParams.get('refresh') === '1'
  const rawLimit = req.nextUrl.searchParams.get('limit')
  // 未显式传 limit 时使用「设置 → 数据与检索 → 最大结果数」
  const limit = rawLimit
    ? clampFeedLimit(rawLimit)
    : (await getFeedSettings()).maxResults

  if (!refresh) {
    const cached = await db.paper.findMany({
      orderBy: [{ publishedAt: 'desc' }, { fetchedAt: 'desc' }],
      take: limit,
    })
    if (cached.length > 0) {
      return NextResponse.json({ papers: cached, cached: true })
    }
  }

  const papers: Array<{
    title: string; authors: string; abstract: string;
    url: string; tags: string; publishedAt: Date | null
  }> = []

  try {
    // 从 AITOP 拉取研究/论文类内容（新版分类 slug: paper）
    const items = await fetchAihotItems({ category: 'paper', take: 30 })
    // 也拉取关键词搜索的论文相关内容
    const searchItems = await fetchAihotItems({ q: 'paper arxiv 论文', take: 20 })
    // 分类/搜索都为空时退回全量最新，避免论文页无数据
    const aihotItems = await fetchAihotSkillSupplement({ take: 30 })
    const fallbackItems =
      items.length === 0 && searchItems.length === 0 && aihotItems.length === 0
        ? await fetchAihotItems({ take: 50 })
        : []

    const allItems = [...items, ...searchItems, ...fallbackItems, ...aihotItems]
    const seen = new Set<string>()

    for (const item of allItems) {
      if (seen.has(item.url)) continue
      seen.add(item.url)
      const category = item.category.toLowerCase()
      const looksLikePaper = /arxiv|论文|paper|research/i.test(`${item.title} ${item.snippet}`)
      if (category !== 'paper' && category !== 'research' && !looksLikePaper) continue
      const publishedAt = parseAitopPublishedAt(item.publishedAt)

      papers.push({
        title: item.title.replace(/^\[\d+\.\d+\]\s*/, ''),
        authors: '—',
        abstract: item.snippet,
        url: item.url,
        tags: extractTags(`${item.title} ${item.snippet}`),
        publishedAt: publishedAt ? new Date(publishedAt) : null,
      })
    }
  } catch (e) {
    console.error('AITOP papers fetch failed:', e)
  }

  // 持久化
  let saved = 0
  for (const p of papers) {
    try {
      await db.paper.upsert({
        where: { url: p.url },
        create: { ...p },
        update: { title: p.title, abstract: p.abstract, tags: p.tags, publishedAt: p.publishedAt, fetchedAt: new Date() },
      })
      saved++
    } catch { /* ignore */ }
  }

  const fresh = await db.paper.findMany({
    orderBy: [{ publishedAt: 'desc' }, { fetchedAt: 'desc' }],
    take: limit,
  })

  return NextResponse.json({ papers: fresh, cached: false, fetched: saved })
}
