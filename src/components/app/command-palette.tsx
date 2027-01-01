'use client'

import { useEffect, useState, useCallback, useRef } from 'react'
import { useAppStore, ViewKey } from '@/lib/store'
import { cn } from '@/lib/utils'
import { api } from '@/lib/api'
import {
  LayoutDashboard,
  Bot,
  MessageSquare,
  CheckSquare,
  Workflow,
  Newspaper,
  BookOpen,
  FolderOpen,
  Brain,
  Users,
  BarChart3,
  Settings,
  Search,
  ArrowRight,
  Command,
  Sparkles,
  AlertTriangle,
  ExternalLink,
  Hash,
  Clock,
  TrendingUp,
  X,
  UserRound,
  Gauge,
  CreditCard,
} from 'lucide-react'
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@/components/ui/command'

interface CommandItemDef {
  id: string
  label: string
  desc: string
  icon: typeof LayoutDashboard
  view: ViewKey
  keywords: string[]
}

const NAV_COMMANDS: CommandItemDef[] = [
  { id: 'nav-dashboard', label: '仪表盘', desc: '平台总览与实时运行状态', icon: LayoutDashboard, view: 'dashboard', keywords: ['dashboard', '总览', '主页'] },
  { id: 'nav-agents', label: '智能体管理', desc: '创建、配置与编排智能体', icon: Bot, view: 'agents', keywords: ['agent', '智能体', '管理', '创建', '对比'] },
  { id: 'nav-chat', label: '智能体对话', desc: '与智能体进行多轮交互', icon: MessageSquare, view: 'chat', keywords: ['chat', '对话', '聊天', '交互'] },
  { id: 'nav-tasks', label: '任务编排', desc: '任务分配、跟踪与执行', icon: CheckSquare, view: 'tasks', keywords: ['task', '任务', '跟踪', '执行'] },
  { id: 'nav-personal', label: 'Personal Agent', desc: '今日简报、长期目标与主动推进', icon: UserRound, view: 'personal', keywords: ['personal', 'muse', '个人助理', '简报', '目标', '提醒'] },
  { id: 'nav-workflows', label: '工作流编排', desc: '多智能体协作画布', icon: Workflow, view: 'workflows', keywords: ['workflow', '工作流', '编排', '协作'] },
  { id: 'nav-skills', label: '技能管理', desc: '技能与模板管理', icon: Sparkles, view: 'skills', keywords: ['skill', 'template', '技能', '模板', '市场', 'mcp', '部署'] },
  { id: 'nav-knowledge', label: '知识库', desc: '文档管理与智能体调用', icon: BookOpen, view: 'knowledge', keywords: ['knowledge', '知识', '文档', '文档库', '注入'] },
  { id: 'nav-workspace', label: '工作空间', desc: '智能体产物与文件编辑', icon: FolderOpen, view: 'workspace', keywords: ['workspace', '工作空间', '文件', '产物', '编辑'] },
  { id: 'nav-memory', label: '记忆与做梦', desc: '记忆浏览与做梦管理', icon: Brain, view: 'memory', keywords: ['memory', '记忆', '做梦', '回忆', 'consolidation'] },
  { id: 'nav-analytics', label: '数据中心', desc: '用量分析与成本统计', icon: BarChart3, view: 'analytics', keywords: ['analytics', 'usage', '分析', '数据', '成本', '用量', '统计'] },
  { id: 'nav-feed', label: '最新动态', desc: 'AI 资讯与论文追踪', icon: Newspaper, view: 'feed', keywords: ['feed', '资讯', '论文', '动态', '新闻', 'arxiv', 'news', 'papers'] },
  { id: 'nav-settings', label: '平台设置', desc: '系统配置与平台偏好', icon: Settings, view: 'settings', keywords: ['settings', '设置', '配置', '偏好', 'platform', '平台'] },
  { id: 'nav-users', label: '用户管理', desc: '用户账号与权限管理', icon: Users, view: 'users', keywords: ['users', '用户', '账号', '权限', '角色', 'admin'] },
  { id: 'nav-plans', label: '套餐与用量', desc: '当前订阅、额度消耗与升级入口', icon: Gauge, view: 'plans', keywords: ['plan', 'quota', 'usage', '套餐', '用量', '额度', '升级', '订阅', '试用'] },
  { id: 'nav-billing', label: '计费流水', desc: '支付订单、收据与人工对账', icon: CreditCard, view: 'billing', keywords: ['billing', 'payment', 'invoice', '计费', '支付', '订单', '收据', '发票'] },
]

const ACTION_COMMANDS: CommandItemDef[] = [
  { id: 'act-new-agent', label: '新建智能体', desc: '从模板或自定义创建智能体', icon: Bot, view: 'skills', keywords: ['新建', '创建', '智能体', 'agent', '模板'] },
  { id: 'act-start-chat', label: '开始对话', desc: '与智能体开始新对话', icon: MessageSquare, view: 'chat', keywords: ['对话', '聊天', '开始'] },
  { id: 'act-new-task', label: '新建任务', desc: '为智能体分配新任务', icon: CheckSquare, view: 'tasks', keywords: ['新建', '任务', '分配'] },
  { id: 'act-new-workflow', label: '编排工作流', desc: '创建多智能体协作流水线', icon: Workflow, view: 'workflows', keywords: ['工作流', '编排', '创建'] },
  { id: 'act-search-papers', label: '搜索论文', desc: '检索 AI 相关学术论文', icon: BookOpen, view: 'feed', keywords: ['论文', '搜索', '检索'] },
  { id: 'act-refresh-news', label: '刷新资讯', desc: '获取最新 AI 前沿动态', icon: Newspaper, view: 'feed', keywords: ['资讯', '刷新', '最新'] },
]

// 搜索结果类型
interface SearchAgent { id: string; name: string; description: string; type: string; status: string; model: string }
interface SearchTask { id: string; title: string; status: string; priority: string; progress: number; agent: { name: string; type: string } | null }
interface SearchPaper { id: string; title: string; authors: string; url: string; tags: string; publishedAt: string | null }
interface SearchNews { id: string; title: string; snippet: string; source: string; url: string; category: string; publishedAt: string | null }
interface SearchConversation {
  id: string
  title: string
  agentId: string
  agent: { name: string; type: string }
  _count: { messages: number }
  messages?: Array<{ id: string; role: string; content: string; createdAt: string }>
}
interface SearchResults { agents: SearchAgent[]; tasks: SearchTask[]; papers: SearchPaper[]; news: SearchNews[]; conversations: SearchConversation[] }

export function CommandPalette() {
  const { commandOpen, setCommandOpen, setView, setSelectedAgentId, setSelectedConversationId, setDetailAgentId } = useAppStore()
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchResults | null>(null)
  const [searching, setSearching] = useState(false)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [searchHistory, setSearchHistory] = useState<string[]>([])

  // 快捷推荐词
  const QUICK_SUGGESTIONS = [
    'Atlas',
    '多智能体',
    '论文',
    '任务',
    '工作流',
    '对话',
  ]

  // 加载搜索历史
  useEffect(() => {
    try {
      const stored = localStorage.getItem('t-agent_search_history')
      if (stored) setSearchHistory(JSON.parse(stored).slice(0, 8))
    } catch {}
  }, [])

  // 记录搜索历史
  const recordSearch = useCallback((q: string) => {
    const trimmed = q.trim()
    if (!trimmed || trimmed.length < 1) return
    setSearchHistory((prev) => {
      const next = [trimmed, ...prev.filter((s) => s !== trimmed)].slice(0, 8)
      try {
        localStorage.setItem('t-agent_search_history', JSON.stringify(next))
      } catch {}
      return next
    })
  }, [])

  // 清除搜索历史
  const clearHistory = useCallback(() => {
    setSearchHistory([])
    try {
      localStorage.removeItem('t-agent_search_history')
    } catch {}
  }, [])

  // Keyboard shortcut: Cmd+K / Ctrl+K
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        setCommandOpen(!commandOpen)
      }
    }
    window.addEventListener('keydown', down)
    return () => window.removeEventListener('keydown', down)
  }, [commandOpen, setCommandOpen])

  // 重置查询当面板关闭
  useEffect(() => {
    if (!commandOpen) {
      setQuery('')
      setResults(null)
    }
  }, [commandOpen])

  // 防抖搜索
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current)
    const q = query.trim()
    if (!q || q.length < 1) {
      setResults(null)
      setSearching(false)
      return
    }
    setSearching(true)
    debounceRef.current = setTimeout(async () => {
      try {
        const data = await api<SearchResults>(`/api/search?q=${encodeURIComponent(q)}`)
        setResults(data)
        // 有结果时记录搜索历史
        const total = data.agents.length + data.tasks.length + data.papers.length + data.news.length + data.conversations.length
        if (total > 0) recordSearch(q)
      } catch {
        setResults(null)
      } finally {
        setSearching(false)
      }
    }, 220)
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current)
    }
  }, [query])

  const runCommand = useCallback((view: ViewKey) => {
    setCommandOpen(false)
    setView(view)
  }, [setCommandOpen, setView])

  const openAgent = useCallback((id: string) => {
    setCommandOpen(false)
    setSelectedAgentId(id)
    setView('agents')
  }, [setCommandOpen, setSelectedAgentId, setView])

  const openAgentDetail = useCallback((id: string) => {
    setCommandOpen(false)
    setDetailAgentId(id)
  }, [setCommandOpen, setDetailAgentId])

  const openTask = useCallback(() => {
    setCommandOpen(false)
    setView('tasks')
  }, [setCommandOpen, setView])

  const openConversation = useCallback((agentId: string, convId: string) => {
    setCommandOpen(false)
    setSelectedAgentId(agentId)
    setSelectedConversationId(convId)
    setView('chat')
  }, [setCommandOpen, setSelectedAgentId, setSelectedConversationId, setView])

  const openPaper = useCallback((url: string) => {
    setCommandOpen(false)
    window.open(url, '_blank', 'noopener,noreferrer')
  }, [setCommandOpen])

  const openNews = useCallback((url?: string) => {
    setCommandOpen(false)
    if (url && /^https?:\/\//i.test(url)) {
      window.open(url, '_blank', 'noopener,noreferrer')
    } else {
      setView('feed')
    }
  }, [setCommandOpen, setView])

  const hasResults = results && (results.agents.length || results.tasks.length || results.papers.length || results.news.length || results.conversations.length)

  return (
    <CommandDialog open={commandOpen} onOpenChange={setCommandOpen}>
      <CommandInput placeholder="搜索智能体、任务、论文、资讯、会话…" value={query} onValueChange={setQuery} />
      <CommandList>
        <CommandEmpty>{searching ? '搜索中…' : '未找到匹配项'}</CommandEmpty>

        {/* 动态搜索结果 */}
        {hasResults && (
          <>
            {results!.agents.length > 0 && (
              <CommandGroup heading={
                <span className="flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                  <Bot className="h-3 w-3" />
                  智能体 · {results!.agents.length}
                </span>
              }>
                {results!.agents.map((a) => (
                  <CommandItem
                    key={`a-${a.id}`}
                    value={`agent ${a.name} ${a.description} ${a.type}`}
                    onSelect={() => openAgentDetail(a.id)}
                    className="flex items-center gap-3 px-3 py-2.5 cursor-pointer"
                  >
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                      <Bot className="h-3.5 w-3.5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium truncate">{a.name}</div>
                      <div className="text-[11px] text-muted-foreground truncate">{a.description}</div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <ArrowRight className="h-3 w-3 text-muted-foreground" />
                    </div>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}

            {results!.tasks.length > 0 && (
              <CommandGroup heading={
                <span className="flex items-center gap-1.5 text-xs font-semibold text-amber-600 dark:text-amber-400">
                  <CheckSquare className="h-3 w-3" />
                  任务 · {results!.tasks.length}
                </span>
              }>
                {results!.tasks.map((t) => (
                  <CommandItem
                    key={`t-${t.id}`}
                    value={`task ${t.title} ${t.agent?.name ?? ''}`}
                    onSelect={() => openTask()}
                    className="flex items-center gap-3 px-3 py-2.5 cursor-pointer"
                  >
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400">
                      <CheckSquare className="h-3.5 w-3.5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium truncate">{t.title}</div>
                      <div className="text-[11px] text-muted-foreground truncate">
                        {t.agent?.name ?? '未分配'} · {t.status === 'in_progress' ? `${t.progress}%` : t.status}
                      </div>
                    </div>
                    <ArrowRight className="h-3 w-3 text-muted-foreground shrink-0" />
                  </CommandItem>
                ))}
              </CommandGroup>
            )}

            {results!.conversations.length > 0 && (
              <CommandGroup heading={
                <span className="flex items-center gap-1.5 text-xs font-semibold text-cyan-600 dark:text-cyan-400">
                  <MessageSquare className="h-3 w-3" />
                  会话 · {results!.conversations.length}
                </span>
              }>
                {results!.conversations.map((c) => (
                  <CommandItem
                    key={`c-${c.id}`}
                    value={`conversation ${c.title} ${c.agent.name} ${c.messages?.[0]?.content ?? ''}`}
                    onSelect={() => openConversation(c.agentId, c.id)}
                    className="flex items-center gap-3 px-3 py-2.5 cursor-pointer"
                  >
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-cyan-500/10 text-cyan-600 dark:text-cyan-400">
                      <MessageSquare className="h-3.5 w-3.5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium truncate">{c.title}</div>
                      <div className="text-[11px] text-muted-foreground truncate">
                        {c.messages?.[0]?.content || `${c.agent.name} · ${c._count.messages} 条消息`}
                      </div>
                    </div>
                    <ArrowRight className="h-3 w-3 text-muted-foreground shrink-0" />
                  </CommandItem>
                ))}
              </CommandGroup>
            )}

            {results!.papers.length > 0 && (
              <CommandGroup heading={
                <span className="flex items-center gap-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400">
                  <BookOpen className="h-3 w-3" />
                  论文 · {results!.papers.length}
                </span>
              }>
                {results!.papers.map((p) => (
                  <CommandItem
                    key={`p-${p.id}`}
                    value={`paper ${p.title} ${p.authors} ${p.tags}`}
                    onSelect={() => openPaper(p.url)}
                    className="flex items-center gap-3 px-3 py-2.5 cursor-pointer"
                  >
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400">
                      <BookOpen className="h-3.5 w-3.5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium truncate">{p.title}</div>
                      <div className="text-[11px] text-muted-foreground truncate">{p.authors || '未知作者'}</div>
                    </div>
                    <ExternalLink className="h-3 w-3 text-muted-foreground shrink-0" />
                  </CommandItem>
                ))}
              </CommandGroup>
            )}

            {results!.news.length > 0 && (
              <CommandGroup heading={
                <span className="flex items-center gap-1.5 text-xs font-semibold text-violet-600 dark:text-violet-400">
                  <Newspaper className="h-3 w-3" />
                  资讯 · {results!.news.length}
                </span>
              }>
                {results!.news.map((n) => (
                  <CommandItem
                    key={`n-${n.id}`}
                    value={`news ${n.title} ${n.source} ${n.snippet}`}
                    onSelect={() => openNews(n.url)}
                    className="flex items-center gap-3 px-3 py-2.5 cursor-pointer"
                  >
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-violet-500/10 text-violet-600 dark:text-violet-400">
                      <Newspaper className="h-3.5 w-3.5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium truncate">{n.title}</div>
                      <div className="text-[11px] text-muted-foreground truncate">{n.source}</div>
                    </div>
                    <ArrowRight className="h-3 w-3 text-muted-foreground shrink-0" />
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            <CommandSeparator />
          </>
        )}

        {/* 静态快捷操作（无搜索词时显示） */}
        {!query.trim() && (
          <>
            {/* 搜索历史 + 快捷推荐 */}
            {(searchHistory.length > 0 || QUICK_SUGGESTIONS.length > 0) && (
              <CommandGroup heading={
                <span className="flex items-center justify-between w-full">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-violet-600 dark:text-violet-400">
                    <Clock className="h-3 w-3" />
                    {searchHistory.length > 0 ? '最近搜索' : '快捷推荐'}
                  </span>
                  {searchHistory.length > 0 && (
                    <button
                      type="button"
                      onClick={clearHistory}
                      className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground"
                    >
                      <X className="h-2.5 w-2.5" />
                      清除
                    </button>
                  )}
                </span>
              }>
                {/* 搜索历史 chips */}
                {searchHistory.slice(0, 5).map((term) => (
                  <CommandItem
                    key={`hist-${term}`}
                    value={`history ${term}`}
                    onSelect={() => setQuery(term)}
                    className="flex items-center gap-3 px-3 py-2 cursor-pointer"
                  >
                    <Clock className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <span className="text-sm flex-1">{term}</span>
                    <kbd className="text-[10px] text-muted-foreground">搜索</kbd>
                  </CommandItem>
                ))}
                {/* 快捷推荐 chips（无历史时显示更多） */}
                {QUICK_SUGGESTIONS.slice(0, searchHistory.length > 0 ? 3 : 6).map((term) => (
                  <CommandItem
                    key={`sug-${term}`}
                    value={`suggest ${term}`}
                    onSelect={() => setQuery(term)}
                    className="flex items-center gap-3 px-3 py-2 cursor-pointer"
                  >
                    <TrendingUp className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                    <span className="text-sm flex-1">{term}</span>
                    <kbd className="text-[10px] text-muted-foreground">搜索</kbd>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            <CommandSeparator />
            <CommandGroup heading={
              <span className="flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                <Sparkles className="h-3 w-3" />
                快捷操作
              </span>
            }>
              {ACTION_COMMANDS.map((cmd) => {
                const Icon = cmd.icon
                return (
                  <CommandItem
                    key={cmd.id}
                    value={`${cmd.label} ${cmd.keywords.join(' ')}`}
                    onSelect={() => runCommand(cmd.view)}
                    className="flex items-center gap-3 px-3 py-2.5 cursor-pointer"
                  >
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                      <Icon className="h-3.5 w-3.5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium">{cmd.label}</div>
                      <div className="text-[11px] text-muted-foreground">{cmd.desc}</div>
                    </div>
                    <ArrowRight className="h-3 w-3 text-muted-foreground shrink-0" />
                  </CommandItem>
                )
              })}
            </CommandGroup>
            <CommandSeparator />
            <CommandGroup heading={
              <span className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                <Command className="h-3 w-3" />
                导航
              </span>
            }>
              {NAV_COMMANDS.map((cmd) => {
                const Icon = cmd.icon
                return (
                  <CommandItem
                    key={cmd.id}
                    value={`${cmd.label} ${cmd.keywords.join(' ')}`}
                    onSelect={() => runCommand(cmd.view)}
                    className="flex items-center gap-3 px-3 py-2 cursor-pointer"
                  >
                    <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <div className="flex-1 min-w-0">
                      <span className="text-sm">{cmd.label}</span>
                    </div>
                    <kbd className="hidden sm:inline-flex h-5 items-center gap-0.5 rounded border bg-muted px-1.5 text-[10px] text-muted-foreground font-mono">
                      Go
                    </kbd>
                  </CommandItem>
                )
              })}
            </CommandGroup>
          </>
        )}
      </CommandList>
      {query.trim() && (
        <div className="flex items-center justify-between border-t border-border px-3 py-2 text-[11px] text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <Search className="h-3 w-3" />
            {searching ? '正在检索…' : `共 ${hasResults ? (results!.agents.length + results!.tasks.length + results!.conversations.length + results!.papers.length + results!.news.length) : 0} 条结果`}
          </span>
          <span className="flex items-center gap-1.5">
            <Hash className="h-3 w-3" />
            跨资源搜索
          </span>
        </div>
      )}
    </CommandDialog>
  )
}
