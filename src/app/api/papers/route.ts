import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { fetchAihotItems } from '@/lib/llm'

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
  const refresh = req.nextUrl.searchParams.get('refresh') === '1'
  const limit = parseInt(req.nextUrl.searchParams.get('limit') || '30')

  if (!refresh) {
    const cached = await db.paper.findMany({
      orderBy: { fetchedAt: 'desc' },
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
    // 从 aihot 拉取研究/论文类内容
    const items = await fetchAihotItems({ mode: 'selected', category: 'research', take: 30 })
    // 也拉取关键词搜索的论文相关内容
    const searchItems = await fetchAihotItems({ mode: 'selected', q: 'paper arxiv 论文', take: 20 })

    const allItems = [...items, ...searchItems]
    const seen = new Set<string>()

    for (const item of allItems) {
      if (seen.has(item.url)) continue
      seen.add(item.url)
      // 只保留论文/研究相关的 URL
      const url = item.url.toLowerCase()
      if (!url.includes('arxiv') && !url.includes('research.') && !url.includes('github') &&
          !url.includes('paper') && !item.category.includes('research')) continue

      papers.push({
        title: item.title.replace(/^\[\d+\.\d+\]\s*/, ''),
        authors: '—',
        abstract: item.snippet,
        url: item.url,
        tags: extractTags(`${item.title} ${item.snippet}`),
        publishedAt: item.publishedAt ? new Date(item.publishedAt) : null,
      })
    }
  } catch (e) {
    console.error('aihot papers fetch failed:', e)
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
    orderBy: { fetchedAt: 'desc' },
    take: limit,
  })

  return NextResponse.json({ papers: fresh, cached: false, fetched: saved })
}
