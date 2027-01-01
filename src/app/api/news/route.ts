import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { fetchAihotItems, fetchAihotSkillSupplement } from '@/lib/llm'
import { requireSession } from '@/lib/session-guard'
import { clampFeedLimit, getFeedSettings } from '@/lib/feed-settings'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

// AITOP category → 本地 category 映射（新 slug + 旧值兼容）
function mapCategory(aitopCategory: string): string {
  const c = aitopCategory.toLowerCase()
  if (c === 'paper' || c.includes('paper') || c.includes('research') || c.includes('论文')) return 'research'
  if (c === 'ai-models' || c.includes('release') || c.includes('launch') || c.includes('model') || c.includes('发布')) return 'release'
  if (c === 'ai-products' || c.includes('product') || c.includes('platform') || c.includes('tool') || c.includes('产品')) return 'product'
  return 'news'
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
    const cached = await db.newsArticle.findMany({
      orderBy: [{ publishedAt: 'desc' }, { fetchedAt: 'desc' }],
      take: limit,
    })
    if (cached.length > 0) {
      return NextResponse.json({ articles: cached, cached: true })
    }
  }

  // 从 AITOP API（原 AI HOT）拉取 AI 资讯
  const articles: Array<{
    title: string; url: string; snippet: string; source: string;
    category: string; publishedAt: Date | null
  }> = []

  try {
    // 拉取精选 AI 动态（覆盖行业/产品/研究）
    const items = await fetchAihotItems({ mode: 'selected', take: 50 })
    // 数据源为空时再尝试全量模式，避免精选池当天为空导致「最新动态」整页空白
    const fallbackItems = items.length > 0 ? [] : await fetchAihotItems({ mode: 'all', take: 50 })
    // AIHOT Agent Skill 为匿名只读公开能力，默认作为补充源（设 AIHOT_SKILL_COMPLEMENT=false 可关闭）。
    const aihotItems = await fetchAihotSkillSupplement({ take: 100 })
    const allItems = [...items, ...fallbackItems, ...aihotItems]
    const seen = new Set<string>()
    for (const item of allItems) {
      if (seen.has(item.url)) continue
      seen.add(item.url)
      articles.push({
        title: item.title,
        url: item.url,
        snippet: item.snippet,
        source: item.source,
        category: mapCategory(item.category),
        publishedAt: item.publishedAt ? new Date(item.publishedAt) : null,
      })
    }
  } catch (e) {
    console.error('AITOP news fetch failed:', e)
  }

  // 持久化到数据库
  let saved = 0
  for (const a of articles) {
    try {
      await db.newsArticle.upsert({
        where: { urlUnique: a.url },
        create: {
          title: a.title, url: a.url, snippet: a.snippet, source: a.source,
          category: a.category, publishedAt: a.publishedAt, urlUnique: a.url,
        },
        update: {
          title: a.title, snippet: a.snippet, category: a.category,
          publishedAt: a.publishedAt, fetchedAt: new Date(),
        },
      })
      saved++
    } catch { /* ignore dup */ }
  }

  // 最新动态优先按发布时间展示，而不是按抓取时间；否则一次刷新会把旧内容顶到前面。
  const fresh = await db.newsArticle.findMany({
    orderBy: [{ publishedAt: 'desc' }, { fetchedAt: 'desc' }],
    take: limit,
  })

  return NextResponse.json({ articles: fresh, cached: false, fetched: saved })
}
