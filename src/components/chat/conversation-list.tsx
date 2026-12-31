// 会话列表组件：三栏布局中栏，独立成栏展示当前智能体的会话列表

import { useMemo, useState } from 'react'
import { cn } from '@/lib/utils'
import { getAgentTypeInfo } from '@/lib/agents'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { EmptyState, SectionSkeleton } from '@/components/ui/feedback'
import { Plus, MessageSquare, Hash, Clock, Trash2, Bot, Search } from 'lucide-react'
import { TYPE_ICON_MAP, formatTime } from './constants'
import type { Agent, Conversation } from './types'

export interface ConversationListProps {
  conversations: Conversation[]
  selectedId: string | null
  onSelect: (id: string) => void
  onDelete: (id: string) => void
  onNew: () => void
  loading: boolean
  currentAgent: Agent
}

export function ConversationList({
  conversations,
  selectedId,
  onSelect,
  onDelete,
  onNew,
  loading,
  currentAgent,
}: ConversationListProps) {
  const agentInfo = getAgentTypeInfo(currentAgent.type)
  const AgentIcon = TYPE_ICON_MAP[agentInfo.icon] ?? Bot
  const [query, setQuery] = useState('')
  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    if (!keyword) return conversations
    return conversations.filter((conversation) =>
      conversation.title.toLowerCase().includes(keyword)
    )
  }, [conversations, query])

  return (
    <div className="flex h-full flex-col overflow-hidden bg-background">
      {/* 顶部信息条：当前智能体 + 新建会话按钮 */}
      <div className="space-y-2.5 border-b border-border px-3 py-3">
        <div className="flex items-center gap-2">
        <span
          className={cn(
            'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-sm',
            agentInfo.gradient
          )}
          aria-hidden="true"
        >
          <AgentIcon className="h-3.5 w-3.5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold truncate">{currentAgent.name}</p>
          <p className="text-[10px] text-muted-foreground truncate">{agentInfo.label}</p>
        </div>
        <Button
          onClick={onNew}
          size="icon"
          className="h-8 w-8 shrink-0 rounded-xl bg-foreground text-background hover:bg-foreground/85"
          aria-label="新建会话"
        >
          <Plus className="h-3.5 w-3.5" />
        </Button>
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索会话…"
            aria-label="搜索会话"
            className="h-8 rounded-xl border-transparent bg-muted/50 pl-8 text-xs shadow-none"
          />
        </div>
      </div>

      {/* 会话列表 */}
      <div className="flex-1 min-h-0">
        <ScrollArea className="h-full">
          {loading ? (
            <SectionSkeleton rows={4} className="p-3" />
          ) : filtered.length === 0 ? (
            <EmptyState
              compact
              icon={<MessageSquare className="h-6 w-6" />}
              title={query ? '没有匹配的会话' : '暂无会话'}
              description={query ? '换个关键词试试' : '点击右上角按钮开始一段新对话'}
              action={
                <Button
                  size="sm"
                  onClick={onNew}
                  className="h-7 gap-1 bg-gradient-to-br from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white focus-visible:ring-2 focus-visible:ring-emerald-500/40"
                >
                  <Plus className="h-3.5 w-3.5" />
                  新建会话
                </Button>
              }
            />
          ) : (
            <div className="p-2 space-y-1">
              {filtered.map((conv) => {
                const active = conv.id === selectedId
                return (
                  <div
                    key={conv.id}
                    onClick={() => onSelect(conv.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        onSelect(conv.id)
                      }
                    }}
                    role="button"
                    tabIndex={0}
                    aria-label={`打开会话 ${conv.title}`}
                    className={cn(
                      'group relative w-full cursor-pointer rounded-xl border p-2.5 text-left outline-none transition-all focus-visible:ring-2 focus-visible:ring-emerald-500/40',
                      active
                        ? 'border-emerald-500/25 bg-emerald-500/10'
                        : 'border-transparent hover:border-border/70 hover:bg-muted/40'
                    )}
                  >
                    <div className="flex items-start gap-2">
                      <div
                        className={cn(
                          'mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded bg-gradient-to-br text-white',
                          agentInfo.gradient
                        )}
                      >
                        <AgentIcon className="h-3 w-3" />
                      </div>
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="text-xs font-medium truncate">{conv.title}</p>
                        <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
                          <span className="inline-flex items-center gap-0.5">
                            <Hash className="h-2.5 w-2.5" />
                            {conv._count?.messages ?? 0}
                          </span>
                          <span className="inline-flex items-center gap-0.5">
                            <Clock className="h-2.5 w-2.5" />
                            {formatTime(conv.updatedAt)}
                          </span>
                        </div>
                      </div>
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          onDelete(conv.id)
                        }}
                        className="opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-destructive rounded p-0.5 outline-none focus-visible:ring-2 focus-visible:ring-destructive/40"
                        aria-label={`删除会话 ${conv.title}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </ScrollArea>
      </div>
    </div>
  )
}
