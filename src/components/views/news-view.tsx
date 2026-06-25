'use client'

import { useEffect, useMemo, useState, useCallback } from 'react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { matchOptimizationDirections, getOptimizationDirection } from '@/lib/agents'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Newspaper,
  RefreshCw,
  Search,
  ExternalLink,
  Globe,
  Sparkles,
  Inbox,
  Clock,
  Zap,
  BookmarkPlus,
  Loader2,
} from 'lucide-react'

// 资讯文章数据结构
interface NewsArticle {
  id: string
  title: string
  url: string
  snippet: string
  source: string
  category: string
  publishedAt: string | null
  fetchedAt: string
}

interface NewsResponse {
  articles: NewsArticle[]
  cached: boolean
  fetched?: number
}

// 分类配置：标签文案 + 徽章颜色
const CATEGORY_CONFIG: Record<
  string,
  { label: string; badge: string; dot: string }
> = {
  news: {
    label: '资讯',
    badge: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-0',
    dot: 'bg-emerald-500',
  },
  release: {
    label: '发布',
    badge: 'bg-violet-500/15 text-violet-600 dark:text-violet-400 border-0',
    dot: 'bg-violet-500',
  },
  research: {
    label: '研究',
    badge: 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 border-0',
    dot: 'bg-cyan-500',
  },
  product: {
    label: '产品',
    badge: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-0',
    dot: 'bg-amber-500',
  },
}

// 分类筛选 tabs
const CATEGORY_TABS = [
  { value: 'all', label: '全部' },
  { value: 'news', label: '资讯' },
  { value: 'release', label: '发布' },
  { value: 'research', label: '研究' },
  { value: 'product', label: '产品' },
]

/**
 * 相对时间格式化：将时间字符串转为相对描述
 * 例如 "2小时前"、"3天前"、"刚刚"
 */
function formatRelativeTime(input: string | null): string {
  if (!input) return '未知时间'
  const d = new Date(input)
  if (isNaN(d.getTime())) return '未知时间'
  const diff = Date.now() - d.getTime()
  const sec = Math.floor(diff / 1000)
  if (sec < 60) return '刚刚'
  const min = Math.floor(sec / 60)
  if (min < 60) return `${min} 分钟前`
  const hr = Math.floor(min / 60)
  if (hr < 24) return `${hr} 小时前`
  const day = Math.floor(hr / 24)
  if (day < 30) return `${day} 天前`
  const month = Math.floor(day / 30)
  if (month < 12) return `${month} 个月前`
  return `${Math.floor(month / 12)} 年前`
}

// 从 URL 提取域名用于显示
function getDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

export function NewsView() {
  const [articles, setArticles] = useState<NewsArticle[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [category, setCategory] = useState<string>('all')
  const [search, setSearch] = useState('')
  const [lastUpdated, setLastUpdated] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  // 拉取资讯数据
  const fetchNews = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true)
    else setLoading(true)
    setError(null)
    try {
      const url = refresh ? '/api/news?refresh=1' : '/api/news'
      const data = await api<NewsResponse>(url)
      setArticles(data.articles || [])
      if (data.articles.length > 0) {
        // 取最新一条 fetchedAt 作为最后更新时间
        const latest = data.articles.reduce((acc, a) => {
          const t = new Date(a.fetchedAt).getTime()
          return t > acc ? t : acc
        }, 0)
        setLastUpdated(latest ? new Date(latest).toISOString() : null)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '加载资讯失败')
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    fetchNews(false)
  }, [fetchNews])

  // 客户端过滤：分类 + 搜索（标题/摘要）
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return articles.filter((a) => {
      if (category !== 'all' && a.category !== category) return false
      if (q && !a.title.toLowerCase().includes(q) && !a.snippet.toLowerCase().includes(q)) return false
      return true
    })
  }, [articles, category, search])

  // 各分类计数
  const counts = useMemo(() => {
    const map: Record<string, number> = { all: articles.length }
    for (const a of articles) {
      map[a.category] = (map[a.category] || 0) + 1
    }
    return map
  }, [articles])

  // 加载骨架屏
  if (loading) {
    return (
      <div className="space-y-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <Skeleton className="h-10 w-48" />
          <Skeleton className="h-9 w-40" />
        </div>
        <Skeleton className="h-9 w-full max-w-md" />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-44 w-full rounded-xl" />
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* 顶部标题栏 */}
      <div className="relative overflow-hidden rounded-2xl border border-border bg-gradient-to-br from-emerald-500/10 via-teal-500/5 to-transparent p-6">
        <div className="bg-grid absolute inset-0 opacity-30" />
        <div className="relative flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-0">
                <Newspaper className="h-3 w-3 mr-1" />
                AI 前沿资讯
              </Badge>
              <Badge variant="outline" className="font-normal">
                <span className={cn('h-1.5 w-1.5 rounded-full mr-1.5', refreshing ? 'bg-amber-500' : 'bg-emerald-500 pulse-ring')} />
                {refreshing ? '正在抓取' : '数据已同步'}
              </Badge>
            </div>
            <h2 className="text-2xl font-bold tracking-tight">
              AI <span className="text-gradient">前沿资讯</span>
            </h2>
            <p className="text-sm text-muted-foreground max-w-xl">
              实时追踪 OpenAI、Anthropic、Google DeepMind 等厂商的产品发布、研究进展与行业动态。
            </p>
            {lastUpdated && (
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Clock className="h-3 w-3" />
                <span>最后更新：{formatRelativeTime(lastUpdated)}</span>
                {error && <span className="text-amber-600 dark:text-amber-400">· 上次刷新失败</span>}
              </div>
            )}
          </div>
          <Button
            onClick={() => fetchNews(true)}
            disabled={refreshing}
            className="bg-gradient-to-br from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white"
          >
            <RefreshCw className={cn('h-4 w-4 mr-1.5', refreshing && 'animate-spin')} />
            {refreshing ? '抓取中…' : '刷新资讯'}
          </Button>
        </div>
      </div>

      {/* 搜索框 */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          placeholder="搜索标题或摘要…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-9 max-w-xl"
        />
      </div>

      {/* 分类筛选 tabs */}
      <Tabs value={category} onValueChange={setCategory}>
        <TabsList className="flex-wrap h-auto">
          {CATEGORY_TABS.map((t) => (
            <TabsTrigger key={t.value} value={t.value} className="gap-1.5">
              {t.label}
              <span className="text-[10px] text-muted-foreground tabular-nums">
                {counts[t.value] || 0}
              </span>
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {/* 资讯卡片列表 */}
      {filtered.length === 0 ? (
        <EmptyState search={search} category={category} onRefresh={() => fetchNews(true)} refreshing={refreshing} />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filtered.map((a) => (
            <NewsCard key={a.id} article={a} />
          ))}
        </div>
      )}
    </div>
  )
}

// 单条资讯卡片
function NewsCard({ article }: { article: NewsArticle }) {
  const cat = CATEGORY_CONFIG[article.category] || CATEGORY_CONFIG.news
  const domain = getDomain(article.url)
  const optDirections = matchOptimizationDirections(`${article.title} ${article.snippet}`)
  const [saving, setSaving] = useState(false)

  // 收录到知识库
  const saveToKnowledge = useCallback(async () => {
    if (saving) return
    setSaving(true)
    try {
      await api<{ item: { id: string } }>('/api/knowledge', {
        method: 'POST',
        body: JSON.stringify({
          title: article.title,
          content: article.snippet || article.title,
          category: 'news',
          source: article.source || domain,
          sourceUrl: article.url,
        }),
      })
      toast.success('已收录到知识库')
    } catch (e) {
      toast.error('收录失败', { description: (e as Error).message })
    } finally {
      setSaving(false)
    }
  }, [article, domain, saving])

  return (
    <Card className="group relative overflow-hidden hover:shadow-lg hover:border-emerald-500/40 transition-all">
      <div className={cn('absolute left-0 top-0 h-full w-0.5', cat.dot)} />
      <CardContent className="space-y-3 p-5">
        {/* 顶部元信息 */}
        <div className="flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <Globe className="h-3 w-3 text-muted-foreground shrink-0" />
            <span className="text-muted-foreground truncate">{article.source || domain}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Badge className={cn('h-5 text-[10px] px-1.5 font-medium', cat.badge)}>
              {cat.label}
            </Badge>
            <span className="text-muted-foreground tabular-nums">
              {formatRelativeTime(article.publishedAt || article.fetchedAt)}
            </span>
          </div>
        </div>

        {/* 标题 */}
        <a
          href={article.url}
          target="_blank"
          rel="noopener noreferrer"
          className="block group/title"
        >
          <h3 className="text-base font-semibold leading-snug line-clamp-2 group-hover/title:text-emerald-600 dark:group-hover/title:text-emerald-400 transition-colors">
            {article.title}
          </h3>
        </a>

        {/* 摘要 */}
        <p className="text-sm text-muted-foreground line-clamp-3 leading-relaxed">
          {article.snippet || '暂无摘要'}
        </p>

        {/* 优化方向标签 */}
        {optDirections.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {optDirections.map((key) => {
              const d = getOptimizationDirection(key)
              if (!d) return null
              return (
                <span
                  key={key}
                  className={cn(
                    'inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[9px] font-medium',
                    d.color === 'violet' && 'bg-violet-500/10 text-violet-600 dark:text-violet-400',
                    d.color === 'emerald' && 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
                    d.color === 'cyan' && 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400',
                    d.color === 'amber' && 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
                    d.color === 'teal' && 'bg-teal-500/10 text-teal-600 dark:text-teal-400',
                    d.color === 'rose' && 'bg-rose-500/10 text-rose-600 dark:text-rose-400',
                  )}
                  title={d.description}
                >
                  <Sparkles className="h-2 w-2" />
                  {d.label}
                </span>
              )
            })}
          </div>
        )}

        {/* 底部 */}
        <div className="flex items-center justify-between pt-1">
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground min-w-0">
            <span className={cn('h-2 w-2 rounded-full shrink-0', cat.dot)} />
            <span className="truncate">{domain}</span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <Button
              variant="ghost"
              size="sm"
              onClick={saveToKnowledge}
              disabled={saving}
              className="h-7 px-2 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-emerald-600 dark:hover:text-emerald-400"
              aria-label="收录到知识库"
              title="收录到知识库"
            >
              {saving ? (
                <Loader2 className="h-3 w-3 mr-1 animate-spin" />
              ) : (
                <BookmarkPlus className="h-3 w-3 mr-1" />
              )}
              {saving ? '收录中…' : '收录'}
            </Button>
            <a
              href={article.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:underline"
            >
              阅读原文
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

// 空状态
function EmptyState({
  search,
  category,
  onRefresh,
  refreshing,
}: {
  search: string
  category: string
  onRefresh: () => void
  refreshing: boolean
}) {
  const hasFilter = !!search || category !== 'all'
  return (
    <Card className="border-dashed">
      <CardContent className="flex flex-col items-center justify-center py-16 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-500 mb-4">
          {hasFilter ? <Search className="h-7 w-7" /> : <Inbox className="h-7 w-7" />}
        </div>
        <h3 className="text-base font-semibold">
          {hasFilter ? '未找到匹配的资讯' : '暂无资讯数据'}
        </h3>
        <p className="text-sm text-muted-foreground mt-1 max-w-sm">
          {hasFilter
            ? '试试调整搜索关键词或切换分类筛选条件'
            : '点击下方按钮从网络抓取最新 AI 行业动态'}
        </p>
        {!hasFilter && (
          <Button
            onClick={onRefresh}
            disabled={refreshing}
            variant="outline"
            className="mt-4 border-emerald-500/40 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10"
          >
            {refreshing ? (
              <RefreshCw className="h-4 w-4 mr-1.5 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4 mr-1.5" />
            )}
            {refreshing ? '抓取中…' : '立即抓取'}
          </Button>
        )}
        <div className="mt-6 flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <Zap className="h-3 w-3" />
          数据来源：实时网络搜索聚合
        </div>
      </CardContent>
    </Card>
  )
}
