'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { getAgentTypeInfo } from '@/lib/agents'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Skeleton } from '@/components/ui/skeleton'
import { TYPE_ICON_MAP, formatTime } from './constants'
import {
  Bot,
  Clock3,
  Hash,
  MessageSquarePlus,
  MoreHorizontal,
  PanelLeftClose,
  Pencil,
  Pin,
  Search,
  Settings,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react'
import type { Agent, Conversation, GroupConversation } from './types'

export interface ChatSidebarProps {
  currentAgent: Agent
  groupMode: boolean
  conversations: Conversation[]
  groupConversations: GroupConversation[]
  selectedConversationId: string | null
  selectedGroupConvId: string | null
  loadingConversations: boolean
  loadingGroupConversations: boolean
  onSelectConversation: (id: string) => void
  onSelectGroupConversation: (id: string) => void
  onNewConversation: () => void
  onNewGroup: () => void
  onRenameConversation: (id: string, title: string) => Promise<boolean>
  onTogglePinnedConversation: (id: string, pinned: boolean) => Promise<boolean>
  onDeleteConversation: (id: string) => void
  onDeleteGroupConversation: (id: string) => void
  onManageGroup: (conversation: GroupConversation) => void
  onOpenPersonal: () => void
  /** 是否展示 Personal 助手坞入口（默认仅 Personal 智能体显示） */
  showPersonalEntry?: boolean
  onSearch?: (query: string) => void
  onModeChange?: (groupMode: boolean) => void
  /** 覆盖式历史抽屉模式：不做侧栏边框，由 ChatView 统一处理遮罩 */
  overlay?: boolean
  width?: number
  resizeHandle?: React.ReactNode
  onCollapse?: () => void
}

export function ChatSidebar({
  currentAgent,
  groupMode,
  conversations,
  groupConversations,
  selectedConversationId,
  selectedGroupConvId,
  loadingConversations,
  loadingGroupConversations,
  onSelectConversation,
  onSelectGroupConversation,
  onNewConversation,
  onNewGroup,
  onRenameConversation,
  onTogglePinnedConversation,
  onDeleteConversation,
  onDeleteGroupConversation,
  onManageGroup,
  onOpenPersonal,
  showPersonalEntry = false,
  onSearch,
  onModeChange,
  overlay,
  width,
  resizeHandle,
  onCollapse,
}: ChatSidebarProps) {
  const [query, setQuery] = useState('')
  const [showSearchHint, setShowSearchHint] = useState(false)
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => {
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current)
  }, [])
  const [editingConversationId, setEditingConversationId] = useState<string | null>(null)
  const [editingTitle, setEditingTitle] = useState('')
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [pinnedId, setPinnedId] = useState<string | null>(null)
  const cancelRenameRef = useRef(false)
  const agentInfo = getAgentTypeInfo(currentAgent.type)
  const AgentIcon = TYPE_ICON_MAP[agentInfo.icon] ?? Bot
  const isPersonal = currentAgent.type === 'personal' || showPersonalEntry

  const filteredConversations = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    if (!keyword) return conversations
    return conversations.filter((conversation) =>
      `${conversation.title} ${conversation.messages?.[0]?.content ?? ''}`
        .toLowerCase()
        .includes(keyword)
    )
  }, [conversations, query])

  const filteredGroups = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    if (!keyword) return groupConversations
    return groupConversations.filter((conversation) =>
      `${conversation.title} ${conversation.description}`.toLowerCase().includes(keyword)
    )
  }, [groupConversations, query])

  const loading = groupMode ? loadingGroupConversations : loadingConversations

  const startRename = (conversation: Conversation) => {
    cancelRenameRef.current = false
    setEditingConversationId(conversation.id)
    setEditingTitle(conversation.title)
  }

  const cancelRename = () => {
    cancelRenameRef.current = true
    setEditingConversationId(null)
    setEditingTitle('')
  }

  const submitRename = async (id: string) => {
    const title = editingTitle.trim()
    if (!title) {
      cancelRename()
      return
    }
    if (renamingId) return
    setRenamingId(id)
    try {
      const ok = await onRenameConversation(id, title)
      if (ok) cancelRename()
    } finally {
      setRenamingId(null)
    }
  }

  const togglePinned = async (conversation: Conversation) => {
    if (pinnedId) return
    setPinnedId(conversation.id)
    try {
      await onTogglePinnedConversation(conversation.id, !conversation.pinned)
    } finally {
      setPinnedId(null)
    }
  }

  return (
    <aside
      style={width ? { width } : undefined}
      className={cn(
        'relative flex h-full shrink-0 flex-col',
        overlay
          ? 'bg-background shadow-2xl'
          : 'border-r border-border/60 bg-background/70'
      )}
    >
      {resizeHandle}
      <div className="space-y-3 border-b border-border/60 px-4 pb-3 pt-4">
        <div className="flex items-start gap-3">
          <div
            className={cn(
              'flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br text-white shadow-md',
              groupMode ? 'from-violet-500 to-purple-600' : agentInfo.gradient
            )}
          >
            {groupMode ? <Users className="h-4.5 w-4.5" /> : <AgentIcon className="h-4.5 w-4.5" />}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <h2 className="truncate text-sm font-semibold">
                {groupMode ? '协作空间' : currentAgent.name}
              </h2>
              {!groupMode && currentAgent.status === 'active' && (
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
              )}
            </div>
            <p className="mt-0.5 line-clamp-1 text-[11px] text-muted-foreground">
              {groupMode ? '多智能体协作与会话' : currentAgent.description || agentInfo.description}
            </p>
          </div>
          <Button
            size="icon"
            variant="ghost"
            onClick={groupMode ? onNewGroup : onNewConversation}
            className="h-8 w-8 shrink-0 rounded-xl bg-foreground text-background hover:bg-foreground/85"
            aria-label={groupMode ? '新建群聊' : '新建会话'}
            title={groupMode ? '新建群聊' : '新建会话'}
          >
            <MessageSquarePlus className="h-4 w-4" />
          </Button>
          {onCollapse && (
            <Button
              size="icon"
              variant="ghost"
              onClick={onCollapse}
              className="h-8 w-8 shrink-0 rounded-xl text-muted-foreground hover:text-foreground"
              aria-label="收起会话列表"
              title="收起会话列表"
            >
              <PanelLeftClose className="h-4 w-4" />
            </Button>
          )}
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => {
              const next = event.target.value
              setQuery(next)
              if (searchTimerRef.current) clearTimeout(searchTimerRef.current)
              if (!onSearch || groupMode) return
              searchTimerRef.current = setTimeout(() => onSearch(next.trim()), 220)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && onSearch && !groupMode) {
                event.preventDefault()
                if (searchTimerRef.current) clearTimeout(searchTimerRef.current)
                onSearch(query.trim())
              }
            }}
            placeholder={groupMode ? '搜索群聊…' : '搜索会话…'}
            aria-label={groupMode ? '搜索群聊' : '搜索会话'}
            className="h-8 rounded-xl border-transparent bg-muted/50 pl-8 text-xs shadow-none focus-visible:border-emerald-500/40"
          />
        </div>
        {onSearch && !groupMode && query.trim().length > 0 && (
          <button
            type="button"
            onClick={() => onSearch(query.trim())}
            onMouseEnter={() => setShowSearchHint(true)}
            onMouseLeave={() => setShowSearchHint(false)}
            className="mt-1 flex w-full items-center justify-between rounded-lg px-1 text-[10px] text-muted-foreground hover:text-emerald-600 dark:hover:text-emerald-400"
          >
            <span>搜索标题与消息内容</span>
            <span>{showSearchHint ? '点击重新检索' : '已同步服务端结果'}</span>
          </button>
        )}
      </div>

      {onModeChange && (
        <div className="mx-3 mt-3 grid grid-cols-2 gap-1 rounded-xl bg-muted/60 p-1">
          <button
            type="button"
            onClick={() => onModeChange(false)}
            className={cn(
              'flex h-8 items-center justify-center gap-1.5 rounded-lg text-[11px] font-medium transition-colors',
              !groupMode
                ? 'bg-background text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            <Hash className="h-3.5 w-3.5" />
            单聊
          </button>
          <button
            type="button"
            onClick={() => onModeChange(true)}
            className={cn(
              'flex h-8 items-center justify-center gap-1.5 rounded-lg text-[11px] font-medium transition-colors',
              groupMode
                ? 'bg-background text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            <Users className="h-3.5 w-3.5" />
            群聊
          </button>
        </div>
      )}

      {isPersonal && !groupMode && (
        <button
          type="button"
          onClick={onOpenPersonal}
          className="group mx-3 mt-3 flex items-center gap-3 rounded-2xl border border-cyan-500/20 bg-gradient-to-br from-cyan-500/10 via-blue-500/5 to-transparent p-3 text-left transition-colors hover:border-cyan-500/35 hover:from-cyan-500/15"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-500 to-blue-600 text-white shadow-sm">
            <Sparkles className="h-4 w-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-xs font-semibold">Personal 助手坞</span>
            <span className="mt-0.5 block truncate text-[10px] text-muted-foreground">
              今日重点、长期目标与收件箱
            </span>
          </span>
          <span className="text-[10px] text-cyan-600 opacity-0 transition-opacity group-hover:opacity-100 dark:text-cyan-400">
            打开
          </span>
        </button>
      )}

      <div className="flex items-center justify-between px-4 pb-1.5 pt-4">
        <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
          {groupMode ? '群聊' : '最近对话'}
        </span>
        <span className="text-[10px] tabular-nums text-muted-foreground">
          {groupMode ? groupConversations.length : conversations.length}
        </span>
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <div className="space-y-1 px-2 pb-4 pt-1">
          {loading ? (
            <div className="space-y-2 p-2">
              {[0, 1, 2, 3].map((item) => (
                <Skeleton key={item} className="h-14 rounded-xl" />
              ))}
            </div>
          ) : groupMode ? (
            filteredGroups.length === 0 ? (
              <SidebarEmpty
                icon={<Users className="h-5 w-5" />}
                title={query ? '没有匹配的群聊' : '还没有群聊'}
                description={query ? '换个关键词试试' : '邀请多个智能体协作'}
                actionLabel="新建群聊"
                onAction={onNewGroup}
              />
            ) : (
              filteredGroups.map((conversation) => {
                const active = conversation.id === selectedGroupConvId
                return (
                  <div
                    key={conversation.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => onSelectGroupConversation(conversation.id)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault()
                        onSelectGroupConversation(conversation.id)
                      }
                    }}
                    className={cn(
                      'group relative cursor-pointer rounded-xl border px-3 py-2.5 outline-none transition-all focus-visible:ring-2 focus-visible:ring-violet-500/40',
                      active
                        ? 'border-violet-500/30 bg-violet-500/10'
                        : 'border-transparent hover:border-border/70 hover:bg-muted/40'
                    )}
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-purple-600 text-white">
                        <Users className="h-3.5 w-3.5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <p className="truncate text-xs font-medium">{conversation.title}</p>
                          <span className="shrink-0 rounded bg-muted px-1 text-[9px] text-muted-foreground">
                            {conversation.agents.length}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-[10px] text-muted-foreground">
                          {conversation.lastMessage?.content || conversation.description || '还没有消息'}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center opacity-0 transition-opacity group-hover:opacity-100">
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation()
                            onManageGroup(conversation)
                          }}
                          className="rounded-md p-1 text-muted-foreground hover:bg-background hover:text-foreground"
                          aria-label={`管理群聊 ${conversation.title}`}
                        >
                          <Settings className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation()
                            onDeleteGroupConversation(conversation.id)
                          }}
                          className="rounded-md p-1 text-muted-foreground hover:bg-background hover:text-destructive"
                          aria-label={`删除群聊 ${conversation.title}`}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                )
              })
            )
          ) : filteredConversations.length === 0 ? (
            <SidebarEmpty
              icon={<Hash className="h-5 w-5" />}
              title={query ? '没有匹配的会话' : '还没有对话'}
              description={query ? '换个关键词试试' : '从一个问题或任务开始'}
              actionLabel="新建会话"
              onAction={onNewConversation}
            />
          ) : (
            filteredConversations.map((conversation) => {
              const active = conversation.id === selectedConversationId
              return (
                <div
                  key={conversation.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => onSelectConversation(conversation.id)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      onSelectConversation(conversation.id)
                    }
                  }}
                  className={cn(
                    'group relative cursor-pointer rounded-xl border px-3 py-2.5 outline-none transition-all focus-visible:ring-2 focus-visible:ring-emerald-500/40',
                    active
                      ? 'border-emerald-500/20 bg-emerald-500/10 shadow-sm'
                      : 'border-transparent hover:border-border/70 hover:bg-muted/40'
                  )}
                >
                  {active && (
                    <span className="absolute left-0 top-1/2 h-6 w-0.5 -translate-y-1/2 rounded-r-full bg-emerald-500" />
                  )}
                  <div className="flex items-center gap-2.5">
                    <span
                      className={cn(
                        'flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-white',
                        agentInfo.gradient
                      )}
                    >
                      <AgentIcon className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      {editingConversationId === conversation.id ? (
                        <input
                          autoFocus
                          value={editingTitle}
                          disabled={renamingId === conversation.id}
                          maxLength={120}
                          onChange={(event) => setEditingTitle(event.target.value)}
                          onClick={(event) => event.stopPropagation()}
                          onFocus={(event) => event.currentTarget.select()}
                          onKeyDown={(event) => {
                            event.stopPropagation()
                            if (event.key === 'Enter') {
                              event.preventDefault()
                              event.currentTarget.blur()
                            }
                            if (event.key === 'Escape') {
                              event.preventDefault()
                              cancelRename()
                            }
                          }}
                          onBlur={() => {
                            if (!cancelRenameRef.current) {
                              void submitRename(conversation.id)
                            }
                          }}
                          aria-label={`重命名会话 ${conversation.title}`}
                          className="h-6 w-full rounded-md border border-emerald-500/40 bg-background px-1.5 text-xs font-medium outline-none ring-emerald-500/20 focus:ring-2"
                        />
                      ) : (
                        <div className="flex min-w-0 items-center gap-1.5">
                          {conversation.pinned && (
                            <span
                              className="shrink-0 rounded-md bg-amber-500/10 px-1 py-0.5 text-[9px] font-medium text-amber-700 dark:text-amber-300"
                              title="已置顶"
                            >
                              置顶
                            </span>
                          )}
                          <p
                            className="truncate text-xs font-medium"
                            title="双击重命名"
                            onDoubleClick={(event) => {
                              event.stopPropagation()
                              startRename(conversation)
                            }}
                          >
                            {conversation.title}
                          </p>
                        </div>
                      )}
                      <div className="mt-1 flex items-center gap-2 text-[10px] text-muted-foreground">
                        <span className="inline-flex items-center gap-0.5">
                          <Hash className="h-2.5 w-2.5" />
                          {conversation._count?.messages ?? 0}
                        </span>
                        {conversation.messages?.[0] && (
                          <span className="min-w-0 flex-1 truncate">
                            {conversation.messages[0].content}
                          </span>
                        )}
                        <span className="inline-flex items-center gap-0.5">
                          <Clock3 className="h-2.5 w-2.5" />
                          {formatTime(conversation.updatedAt)}
                        </span>
                      </div>
                    </div>
                    {editingConversationId !== conversation.id && (
                      <div className="flex shrink-0 items-center opacity-0 transition-opacity group-hover:opacity-100">
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation()
                            void togglePinned(conversation)
                          }}
                          disabled={pinnedId === conversation.id}
                          className={cn(
                            'rounded-md p-1 hover:bg-background',
                            conversation.pinned
                              ? 'text-amber-600 hover:text-amber-700 dark:text-amber-400 dark:hover:text-amber-300'
                              : 'text-muted-foreground hover:text-foreground',
                            pinnedId === conversation.id && 'opacity-50'
                          )}
                          aria-label={conversation.pinned ? `取消置顶 ${conversation.title}` : `置顶会话 ${conversation.title}`}
                          title={conversation.pinned ? '取消置顶' : '置顶会话'}
                        >
                          <Pin className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation()
                            startRename(conversation)
                          }}
                          className="rounded-md p-1 text-muted-foreground hover:bg-background hover:text-foreground"
                          aria-label={`重命名会话 ${conversation.title}`}
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation()
                            onDeleteConversation(conversation.id)
                          }}
                          className="rounded-md p-1 text-muted-foreground hover:bg-background hover:text-destructive"
                          aria-label={`删除会话 ${conversation.title}`}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )
            })
          )}
        </div>
      </ScrollArea>
    </aside>
  )
}

function SidebarEmpty({
  icon,
  title,
  description,
  actionLabel,
  onAction,
}: {
  icon: React.ReactNode
  title: string
  description: string
  actionLabel: string
  onAction: () => void
}) {
  return (
    <div className="mx-1 mt-3 rounded-2xl border border-dashed border-border/80 p-5 text-center">
      <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
        {icon}
      </div>
      <p className="mt-2 text-xs font-medium">{title}</p>
      <p className="mt-1 text-[10px] text-muted-foreground">{description}</p>
      <Button size="sm" variant="outline" onClick={onAction} className="mt-3 h-7 rounded-lg text-[11px]">
        <MoreHorizontal className="mr-1 h-3 w-3" />
        {actionLabel}
      </Button>
    </div>
  )
}
