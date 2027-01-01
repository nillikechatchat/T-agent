'use client'

// 最新动态视图：合并 AI 资讯 + 论文，使用 AITOP API（原 AI HOT）
import { useEffect, useState, useMemo } from 'react'
import { toast } from 'sonner'
import { api, apiFetch } from '@/lib/api'
import { cn, formatTime } from '@/lib/utils'
import { matchOptimizationDirections, getOptimizationDirection } from '@/lib/agents'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Globe, BookOpen, ExternalLink, Search, Sparkles, RefreshCw, Clock, BookmarkPlus } from 'lucide-react'

interface FeedItem {
  title: string
  url: string
  snippet: string
  source: string
  category: string
  publishedAt: string | null
  type: 'news' | 'paper'
}

export function FeedView({ hideHeader = false }: { hideHeader?: boolean }) {
  const [items, setItems] = useState<FeedItem[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [tab, setTab] = useState<'all' | 'news' | 'paper'>('all')
  const [refreshing, setRefreshing] = useState(false)
  const [savedKeys, setSavedKeys] = useState<Set<string>>(() => new Set())
  const [savingKey, setSavingKey] = useState<string | null>(null)

  const itemKey = (item: FeedItem) => `${item.type}:${item.url || item.title}`

  const fetchFeed = async (refresh = false) => {
    setLoading(true)
    if (refresh) setRefreshing(true)
    try {
      // 拉取资讯
      const newsRes = await api<{ articles: Array<{ title: string; url: string; snippet: string; source: string; category: string; publishedAt: string | null }> }>(`/api/news${refresh ? '?refresh=1' : ''}`)
      const newsItems: FeedItem[] = (newsRes.articles || []).map(a => ({
        title: a.title, url: a.url, snippet: a.snippet, source: a.source,
        category: a.category, publishedAt: a.publishedAt, type: 'news' as const,
      }))

      // 拉取论文
      const paperRes = await api<{ papers: Array<{ title: string; url: string; abstract: string; authors: string; tags: string; publishedAt: string | null }> }>(`/api/papers${refresh ? '?refresh=1' : ''}`)
      const paperItems: FeedItem[] = (paperRes.papers || []).map(p => ({
        title: p.title, url: p.url, snippet: p.abstract || '', source: p.authors || '—',
        category: 'research', publishedAt: p.publishedAt, type: 'paper' as const,
      }))

      // 合并 + 按时间排序
      const all = [...newsItems, ...paperItems].sort((a, b) => {
        const ta = a.publishedAt ? new Date(a.publishedAt).getTime() : 0
        const tb = b.publishedAt ? new Date(b.publishedAt).getTime() : 0
        return tb - ta
      })
      setItems(all)
    } catch (e) {
      toast.error('加载失败', { description: (e as Error).message })
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }

  useEffect(() => { fetchFeed() }, [])

  const filtered = useMemo(() => {
    let result = items
    if (tab !== 'all') result = result.filter(i => i.type === tab)
    if (search.trim()) {
      const q = search.toLowerCase()
      result = result.filter(i => i.title.toLowerCase().includes(q) || i.snippet.toLowerCase().includes(q))
    }
    return result
  }, [items, tab, search])

  const counts = useMemo(() => ({
    all: items.length,
    news: items.filter(i => i.type === 'news').length,
    paper: items.filter(i => i.type === 'paper').length,
  }), [items])

  // 收录资讯/论文到知识库
  const saveToKnowledge = async (item: FeedItem) => {
    const key = itemKey(item)
    if (savedKeys.has(key) || savingKey === key) return
    setSavingKey(key)
    try {
      const isPaper = item.type === 'paper'
      const res = await apiFetch('/api/knowledge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: item.title,
          content: item.snippet || '',
          category: isPaper ? 'paper' : 'news',
          source: item.source || '',
          sourceUrl: item.url || '',
        }),
      })
      if (res.ok) {
        setSavedKeys((prev) => new Set(prev).add(key))
        toast.success('已收录到知识库')
      } else {
        toast.error('收录失败')
      }
    } catch {
      toast.error('网络错误')
    } finally {
      setSavingKey(null)
    }
  }

  return (
    <div className="space-y-6">
      {/* Hero */}
      {!hideHeader && (
        <div className="relative overflow-hidden rounded-2xl border border-border bg-gradient-to-br from-emerald-500/10 via-teal-500/5 to-transparent p-6">
          <div className="bg-grid absolute inset-0 opacity-40" />
          <div className="relative space-y-2">
            <div className="flex items-center gap-2 flex-wrap">
              <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-0">
                <Sparkles className="h-3 w-3 mr-1" /> AITOP
              </Badge>
              <Badge variant="outline" className="font-normal">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 mr-1.5 pulse-ring" />
                数据已同步
              </Badge>
            </div>
            <h2 className="text-2xl font-bold tracking-tight">最新动态</h2>
            <p className="text-sm text-muted-foreground max-w-xl">
              汇聚 AI 资讯与学术论文，实时追踪前沿动态。主数据源：AITOP（airebao.com）；AIHOT Skill 补充源仅在获得商用授权后启用
            </p>
            <div className="flex gap-2 pt-1">
              <Button onClick={() => fetchFeed(true)} disabled={refreshing} variant="outline" size="sm">
                <RefreshCw className={cn('h-3.5 w-3.5 mr-1.5', refreshing && 'animate-spin')} />
                刷新
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* 搜索 + Tabs */}
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="搜索动态…" className="h-9 pl-9" />
        </div>
        <div className="flex items-center gap-1 rounded-lg border border-border bg-muted/30 p-0.5">
          {([
            { key: 'all', label: '全部', count: counts.all },
            { key: 'news', label: '资讯', count: counts.news },
            { key: 'paper', label: '论文', count: counts.paper },
          ] as const).map(t => (
            <button key={t.key} onClick={() => setTab(t.key)}
              className={cn('flex items-center gap-1 rounded px-3 py-1 text-xs font-medium transition-colors',
                tab === t.key ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}>
              {t.label}
              <span className={cn('rounded-full px-1 text-[9px] tabular-nums', tab === t.key ? 'bg-primary-foreground/20' : 'bg-muted')}>
                {t.count}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* 列表 */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-48" />)}
        </div>
      ) : filtered.length === 0 ? (
        <Card className="border-dashed"><CardContent className="py-16 text-center text-sm text-muted-foreground">
          {search ? '未找到匹配的动态' : '暂无动态，点击刷新获取最新内容'}
        </CardContent></Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((item, idx) => {
            const isPaper = item.type === 'paper'
            const optDirs = matchOptimizationDirections(`${item.title} ${item.snippet}`)
            const key = itemKey(item)
            const isSaved = savedKeys.has(key)
            const isSaving = savingKey === key
            let hostname = ''
            try {
              hostname = new URL(item.url).hostname
            } catch {
              hostname = item.source
            }
            return (
              <Card key={`${item.url}-${idx}`} className="group relative overflow-hidden hover:shadow-lg hover:border-emerald-500/40 transition-all stagger-in" style={{ animationDelay: `${Math.min(idx * 30, 300)}ms` }}>
                <div className={cn('absolute left-0 top-0 h-full w-0.5', isPaper ? 'bg-rose-500' : 'bg-emerald-500')} />
                <CardContent className="space-y-3 p-5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      {isPaper ? <BookOpen className="h-3 w-3 text-rose-500 shrink-0" /> : <Globe className="h-3 w-3 text-emerald-500 shrink-0" />}
                      <span className="text-muted-foreground truncate">{item.source}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Badge className={cn('h-5 text-[10px] px-1.5 border-0', isPaper ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400' : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400')}>
                        {isPaper ? '论文' : item.category}
                      </Badge>
                      <span className="text-muted-foreground tabular-nums flex items-center gap-0.5">
                        <Clock className="h-2.5 w-2.5" />{item.publishedAt ? formatTime(item.publishedAt) : '—'}
                      </span>
                    </div>
                  </div>
                  <a href={item.url} target="_blank" rel="noopener noreferrer" className="block group/title">
                    <h3 className="text-base font-semibold leading-snug line-clamp-2 group-hover/title:text-emerald-600 dark:group-hover/title:text-emerald-400 transition-colors">{item.title}</h3>
                  </a>
                  <p className="text-sm text-muted-foreground line-clamp-3 leading-relaxed">{item.snippet}</p>
                  {optDirs.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {optDirs.map(key => {
                        const d = getOptimizationDirection(key)
                        if (!d) return null
                        return (
                          <span key={key} className={cn('inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[9px] font-medium',
                            d.color === 'violet' && 'bg-violet-500/10 text-violet-600 dark:text-violet-400',
                            d.color === 'emerald' && 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
                            d.color === 'cyan' && 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400',
                            d.color === 'amber' && 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
                            d.color === 'teal' && 'bg-teal-500/10 text-teal-600 dark:text-teal-400',
                            d.color === 'rose' && 'bg-rose-500/10 text-rose-600 dark:text-rose-400',
                          )} title={d.description}>
                            <Sparkles className="h-2 w-2" />{d.label}
                          </span>
                        )
                      })}
                    </div>
                  )}
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-xs text-muted-foreground truncate">{isPaper ? item.source : hostname}</span>
                    <div className="flex items-center gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-6 text-xs"
                        onClick={() => saveToKnowledge(item)}
                        disabled={isSaved || isSaving}
                      >
                        <BookmarkPlus className="h-3 w-3 mr-1" />
                        {isSaved ? '已收录' : isSaving ? '收录中…' : '收录'}
                      </Button>
                      <a href={item.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:underline">
                        {isPaper ? '阅读论文' : '阅读原文'} <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}
