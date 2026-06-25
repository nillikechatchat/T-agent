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
import {
  FileText,
  RefreshCw,
  Search,
  ExternalLink,
  Star,
  StarOff,
  ChevronDown,
  ChevronUp,
  Sparkles,
  Inbox,
  Clock,
  Bookmark,
  Users,
  BookmarkPlus,
  Loader2,
} from 'lucide-react'

// 论文数据结构
interface Paper {
  id: string
  title: string
  authors: string
  abstract: string
  url: string
  tags: string
  publishedAt: string | null
  fetchedAt: string
  saved: boolean
}

interface PapersResponse {
  papers: Paper[]
  cached: boolean
  fetched?: number
}

// 标签徽章颜色（轮换使用，避免单一色调）
const TAG_COLORS = [
  'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-0',
  'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 border-0',
  'bg-violet-500/15 text-violet-600 dark:text-violet-400 border-0',
  'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-0',
  'bg-teal-500/15 text-teal-600 dark:text-teal-400 border-0',
  'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-0',
]

/**
 * 相对时间格式化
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

// 识别论文来源类型
function getSourceKind(url: string): 'arxiv' | 'github' | 'blog' | 'other' {
  const u = url.toLowerCase()
  if (u.includes('arxiv')) return 'arxiv'
  if (u.includes('github')) return 'github'
  if (u.includes('research.') || u.includes('blog')) return 'blog'
  return 'other'
}

const SOURCE_LABEL: Record<string, string> = {
  arxiv: 'arXiv',
  github: 'GitHub',
  blog: 'Research Blog',
  other: '链接',
}

export function PapersView() {
  const [papers, setPapers] = useState<Paper[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [search, setSearch] = useState('')
  const [activeTag, setActiveTag] = useState<string>('all')
  // 收藏状态前端管理（初始化使用 paper.saved 字段）
  const [savedSet, setSavedSet] = useState<Set<string>>(new Set())
  const [error, setError] = useState<string | null>(null)

  // 拉取论文数据
  const fetchPapers = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true)
    else setLoading(true)
    setError(null)
    try {
      const url = refresh ? '/api/papers?refresh=1' : '/api/papers'
      const data = await api<PapersResponse>(url)
      const list = data.papers || []
      setPapers(list)
      // 初始化收藏集合（来自后端 saved 字段）
      setSavedSet(new Set(list.filter((p) => p.saved).map((p) => p.id)))
    } catch (e) {
      setError(e instanceof Error ? e.message : '加载论文失败')
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    fetchPapers(false)
  }, [fetchPapers])

  // 切换收藏
  const toggleSave = useCallback((id: string) => {
    setSavedSet((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  // 提取所有可用标签
  const allTags = useMemo(() => {
    const set = new Set<string>()
    for (const p of papers) {
      if (p.tags) {
        p.tags.split(',').map((t) => t.trim()).filter(Boolean).forEach((t) => set.add(t))
      }
    }
    return Array.from(set).sort()
  }, [papers])

  // 客户端过滤：标签 + 搜索
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return papers.filter((p) => {
      if (activeTag !== 'all') {
        const tags = p.tags ? p.tags.split(',').map((t) => t.trim()) : []
        if (!tags.includes(activeTag)) return false
      }
      if (q) {
        const hay = `${p.title} ${p.authors} ${p.abstract}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [papers, activeTag, search])

  const savedCount = savedSet.size

  // 加载骨架屏
  if (loading) {
    return (
      <div className="space-y-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <Skeleton className="h-10 w-48" />
          <Skeleton className="h-9 w-40" />
        </div>
        <Skeleton className="h-9 w-full max-w-md" />
        <div className="space-y-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-40 w-full rounded-xl" />
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* 顶部标题栏 */}
      <div className="relative overflow-hidden rounded-2xl border border-border bg-gradient-to-br from-teal-500/10 via-emerald-500/5 to-transparent p-6">
        <div className="bg-grid absolute inset-0 opacity-30" />
        <div className="relative flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="space-y-2">
            <div className="flex items-center gap-2 flex-wrap">
              <Badge className="bg-teal-500/15 text-teal-600 dark:text-teal-400 border-0">
                <FileText className="h-3 w-3 mr-1" />
                学术论文
              </Badge>
              <Badge variant="outline" className="font-normal">
                <Bookmark className="h-3 w-3 mr-1" />
                已收藏 {savedCount}
              </Badge>
              <Badge variant="outline" className="font-normal">
                <span className={cn('h-1.5 w-1.5 rounded-full mr-1.5', refreshing ? 'bg-amber-500' : 'bg-emerald-500 pulse-ring')} />
                {refreshing ? '抓取中' : '已同步'}
              </Badge>
            </div>
            <h2 className="text-2xl font-bold tracking-tight">
              AI <span className="text-gradient">学术论文</span>
            </h2>
            <p className="text-sm text-muted-foreground max-w-xl">
              汇聚 arXiv、Research Blog、GitHub 上的多智能体、推理、工具使用、规模化等前沿研究。
            </p>
            {error && (
              <p className="text-xs text-amber-600 dark:text-amber-400">刷新失败：{error}</p>
            )}
          </div>
          <Button
            onClick={() => fetchPapers(true)}
            disabled={refreshing}
            className="bg-gradient-to-br from-teal-500 to-emerald-600 hover:from-teal-600 hover:to-emerald-700 text-white"
          >
            <RefreshCw className={cn('h-4 w-4 mr-1.5', refreshing && 'animate-spin')} />
            {refreshing ? '抓取中…' : '刷新论文'}
          </Button>
        </div>
      </div>

      {/* 搜索框 */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          placeholder="搜索论文标题、作者或摘要…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-9 max-w-xl"
        />
      </div>

      {/* 标签筛选条 */}
      {allTags.length > 0 && (
        <div className="flex items-center gap-2 flex-wrap">
          <FilterChip
            active={activeTag === 'all'}
            onClick={() => setActiveTag('all')}
            label="全部"
            count={papers.length}
          />
          {allTags.map((tag, i) => {
            const count = papers.filter((p) =>
              p.tags.split(',').map((t) => t.trim()).includes(tag)
            ).length
            return (
              <FilterChip
                key={tag}
                active={activeTag === tag}
                onClick={() => setActiveTag(tag)}
                label={tag}
                count={count}
                colorClass={TAG_COLORS[i % TAG_COLORS.length]}
              />
            )
          })}
        </div>
      )}

      {/* 论文卡片列表（垂直布局） */}
      {filtered.length === 0 ? (
        <EmptyState
          hasFilter={!!search || activeTag !== 'all'}
          onRefresh={() => fetchPapers(true)}
          refreshing={refreshing}
        />
      ) : (
        <div className="space-y-4">
          {filtered.map((p) => (
            <PaperCard
              key={p.id}
              paper={p}
              saved={savedSet.has(p.id)}
              onToggleSave={() => toggleSave(p.id)}
            />
          ))}
        </div>
      )}
    </div>
  )
}

// 筛选 chip
function FilterChip({
  active,
  onClick,
  label,
  count,
  colorClass,
}: {
  active: boolean
  onClick: () => void
  label: string
  count: number
  colorClass?: string
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        'inline-flex items-center gap-1.5 h-7 px-3 rounded-full text-xs font-medium border transition-all',
        active
          ? colorClass || 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-0'
          : 'bg-muted/50 text-muted-foreground border-border hover:bg-accent hover:text-foreground'
      )}
    >
      {label}
      <span className="text-[10px] opacity-70 tabular-nums">{count}</span>
    </button>
  )
}

// 单篇论文卡片（可展开摘要）
function PaperCard({
  paper,
  saved,
  onToggleSave,
}: {
  paper: Paper
  saved: boolean
  onToggleSave: () => void
}) {
  const [expanded, setExpanded] = useState(false)
  const [saving, setSaving] = useState(false)
  const tags = paper.tags ? paper.tags.split(',').map((t) => t.trim()).filter(Boolean) : []
  const source = getSourceKind(paper.url)
  const isArxiv = source === 'arxiv'
  const abstractLong = (paper.abstract?.length || 0) > 220
  const optDirections = matchOptimizationDirections(`${paper.title} ${paper.abstract} ${paper.tags}`)

  // 收录到知识库
  const saveToKnowledge = useCallback(async () => {
    if (saving) return
    setSaving(true)
    try {
      await api<{ item: { id: string } }>('/api/knowledge', {
        method: 'POST',
        body: JSON.stringify({
          title: paper.title,
          content: paper.abstract || paper.title,
          category: 'paper',
          source: paper.authors || SOURCE_LABEL[source],
          sourceUrl: paper.url,
        }),
      })
      toast.success('已收录到知识库')
    } catch (e) {
      toast.error('收录失败', { description: (e as Error).message })
    } finally {
      setSaving(false)
    }
  }, [paper, source, saving])

  return (
    <Card className="group relative overflow-hidden hover:shadow-lg hover:border-emerald-500/40 transition-all">
      <CardContent className="p-5">
        <div className="flex items-start gap-4">
          {/* 主体内容 */}
          <div className="min-w-0 flex-1 space-y-2">
            {/* 标题 */}
            <a
              href={paper.url}
              target="_blank"
              rel="noopener noreferrer"
              className="block group/title"
            >
              <h3 className="text-base font-semibold leading-snug group-hover/title:text-emerald-600 dark:group-hover/title:text-emerald-400 transition-colors">
                {paper.title}
              </h3>
            </a>

            {/* 作者 */}
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Users className="h-3 w-3 shrink-0" />
              <span className="truncate">{paper.authors || '未知作者'}</span>
            </div>

            {/* 摘要（可展开） */}
            {paper.abstract && (
              <div className="text-sm text-muted-foreground leading-relaxed">
                <p className={cn(!expanded && 'line-clamp-3')}>
                  {paper.abstract}
                </p>
                {abstractLong && (
                  <button
                    onClick={() => setExpanded((v) => !v)}
                    className="inline-flex items-center gap-0.5 mt-1 text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:underline"
                  >
                    {expanded ? (
                      <>收起 <ChevronUp className="h-3 w-3" /></>
                    ) : (
                      <>展开全文 <ChevronDown className="h-3 w-3" /></>
                    )}
                  </button>
                )}
              </div>
            )}

            {/* 底部元信息：标签 + 来源 + 时间 */}
            <div className="flex items-center gap-2 flex-wrap pt-1">
              {tags.map((tag, i) => (
                <Badge
                  key={tag}
                  className={cn('h-5 text-[10px] px-1.5 font-medium', TAG_COLORS[i % TAG_COLORS.length])}
                >
                  {tag}
                </Badge>
              ))}
              {/* 优化方向标签 */}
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
              <div className="flex items-center gap-2 text-[11px] text-muted-foreground ml-auto">
                {/* 来源标识 */}
                {isArxiv ? (
                  <span className="inline-flex items-center gap-1 h-5 px-1.5 rounded bg-rose-500/10 text-rose-600 dark:text-rose-400 font-mono text-[10px] font-bold">
                    arXiv
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 h-5 px-1.5 rounded bg-muted text-muted-foreground text-[10px] font-medium">
                    {SOURCE_LABEL[source]}
                  </span>
                )}
                <span className="flex items-center gap-1">
                  <Clock className="h-3 w-3" />
                  {formatRelativeTime(paper.publishedAt || paper.fetchedAt)}
                </span>
              </div>
            </div>
          </div>

          {/* 右侧操作区 */}
          <div className="flex flex-col items-center gap-1 shrink-0">
            <Button
              variant="ghost"
              size="icon"
              onClick={onToggleSave}
              className={cn(
                'h-9 w-9 rounded-lg',
                saved
                  ? 'text-amber-500 hover:bg-amber-500/10'
                  : 'text-muted-foreground hover:bg-accent hover:text-foreground'
              )}
              aria-label={saved ? '取消收藏' : '收藏论文'}
              title={saved ? '取消收藏' : '收藏论文'}
            >
              {saved ? <Star className="h-4 w-4 fill-current" /> : <StarOff className="h-4 w-4" />}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={saveToKnowledge}
              disabled={saving}
              className="h-9 w-9 rounded-lg text-muted-foreground hover:bg-accent hover:text-emerald-600 dark:hover:text-emerald-400"
              aria-label="收录到知识库"
              title="收录到知识库"
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <BookmarkPlus className="h-4 w-4" />
              )}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              asChild
              className="h-9 w-9 rounded-lg text-muted-foreground hover:bg-accent hover:text-emerald-600 dark:hover:text-emerald-400"
              aria-label="打开链接"
              title="打开链接"
            >
              <a href={paper.url} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="h-4 w-4" />
              </a>
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

// 空状态
function EmptyState({
  hasFilter,
  onRefresh,
  refreshing,
}: {
  hasFilter: boolean
  onRefresh: () => void
  refreshing: boolean
}) {
  return (
    <Card className="border-dashed">
      <CardContent className="flex flex-col items-center justify-center py-16 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-teal-500/10 text-teal-500 mb-4">
          {hasFilter ? <Search className="h-7 w-7" /> : <Inbox className="h-7 w-7" />}
        </div>
        <h3 className="text-base font-semibold">
          {hasFilter ? '未找到匹配的论文' : '暂无论文数据'}
        </h3>
        <p className="text-sm text-muted-foreground mt-1 max-w-sm">
          {hasFilter
            ? '试试调整搜索关键词或切换标签筛选'
            : '点击下方按钮从 arXiv、GitHub、Research Blog 抓取最新论文'}
        </p>
        {!hasFilter && (
          <Button
            onClick={onRefresh}
            disabled={refreshing}
            variant="outline"
            className="mt-4 border-teal-500/40 text-teal-600 dark:text-teal-400 hover:bg-teal-500/10"
          >
            {refreshing ? (
              <RefreshCw className="h-4 w-4 mr-1.5 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4 mr-1.5" />
            )}
            {refreshing ? '抓取中…' : '立即抓取'}
          </Button>
        )}
      </CardContent>
    </Card>
  )
}
