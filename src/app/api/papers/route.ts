import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { webSearch } from '@/lib/llm'
import { PAPER_QUERIES } from '@/lib/agents'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

function extractAuthors(snippet: string, title: string): string {
  // Best-effort: arxiv snippets often don't include authors; leave generic
  const m = snippet.match(/by\s+([A-Z][a-zA-Z.\-]+(?:,\s*[A-Z][a-zA-Z.\-]+){0,4})/)
  if (m) return m[1]
  return '—'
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
    title: string
    authors: string
    abstract: string
    url: string
    tags: string
    publishedAt: Date | null
  }> = []

  for (const q of PAPER_QUERIES) {
    try {
      const results = await webSearch(q, 8)
      for (const r of results) {
        if (papers.some((p) => p.url === r.url)) continue
        if (!r.url.includes('arxiv') && !r.url.includes('research.') && !r.url.includes('github')) continue
        const tags = []
        if (r.snippet.toLowerCase().includes('multi-agent')) tags.push('multi-agent')
        if (r.snippet.toLowerCase().includes('reasoning')) tags.push('reasoning')
        if (r.snippet.toLowerCase().includes('tool')) tags.push('tool-use')
        if (r.snippet.toLowerCase().includes('scaling')) tags.push('scaling')
        if (r.snippet.toLowerCase().includes('collaboration')) tags.push('collaboration')
        papers.push({
          title: r.name.replace(/^\[\d+\.\d+\]\s*/, ''),
          authors: extractAuthors(r.snippet, r.name),
          abstract: r.snippet,
          url: r.url,
          tags: tags.join(','),
          publishedAt: r.date ? new Date(r.date) : null,
        })
      }
    } catch (e) {
      console.error('paper search failed for', q, e)
    }
  }

  let saved = 0
  for (const p of papers) {
    try {
      await db.paper.upsert({
        where: { url: p.url },
        create: p,
        update: {
          title: p.title,
          abstract: p.abstract,
          tags: p.tags,
          publishedAt: p.publishedAt,
          fetchedAt: new Date(),
        },
      })
      saved++
    } catch {
      // ignore
    }
  }

  const fresh = await db.paper.findMany({
    orderBy: { fetchedAt: 'desc' },
    take: limit,
  })

  return NextResponse.json({ papers: fresh, cached: false, fetched: saved })
}
