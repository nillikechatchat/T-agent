import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { webSearch } from '@/lib/llm'
import { NEWS_QUERIES } from '@/lib/agents'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

function categorize(text: string): string {
  const t = text.toLowerCase()
  if (t.includes('paper') || t.includes('arxiv') || t.includes('research')) return 'research'
  if (t.includes('release') || t.includes('launch') || t.includes('announce')) return 'release'
  if (t.includes('product') || t.includes('platform') || t.includes('tool')) return 'product'
  return 'news'
}

export async function GET(req: NextRequest) {
  const refresh = req.nextUrl.searchParams.get('refresh') === '1'
  const limit = parseInt(req.nextUrl.searchParams.get('limit') || '30')

  if (!refresh) {
    const cached = await db.newsArticle.findMany({
      orderBy: { fetchedAt: 'desc' },
      take: limit,
    })
    if (cached.length > 0) {
      return NextResponse.json({ articles: cached, cached: true })
    }
  }

  // Fetch fresh from web search
  const articles: Array<{
    title: string
    url: string
    snippet: string
    source: string
    category: string
    publishedAt: Date | null
  }> = []

  for (const q of NEWS_QUERIES) {
    try {
      const results = await webSearch(q, 8)
      for (const r of results) {
        if (articles.some((a) => a.url === r.url)) continue
        articles.push({
          title: r.name,
          url: r.url,
          snippet: r.snippet,
          source: r.host_name,
          category: categorize(`${r.name} ${r.snippet}`),
          publishedAt: r.date ? new Date(r.date) : null,
        })
      }
    } catch (e) {
      console.error('news search failed for', q, e)
    }
  }

  // Persist to DB (upsert by unique url)
  let saved = 0
  for (const a of articles) {
    try {
      await db.newsArticle.upsert({
        where: { urlUnique: a.url },
        create: {
          title: a.title,
          url: a.url,
          snippet: a.snippet,
          source: a.source,
          category: a.category,
          publishedAt: a.publishedAt,
          urlUnique: a.url,
        },
        update: {
          title: a.title,
          snippet: a.snippet,
          category: a.category,
          publishedAt: a.publishedAt,
          fetchedAt: new Date(),
        },
      })
      saved++
    } catch {
      // ignore dup errors
    }
  }

  const fresh = await db.newsArticle.findMany({
    orderBy: { fetchedAt: 'desc' },
    take: limit,
  })

  return NextResponse.json({ articles: fresh, cached: false, fetched: saved })
}
