'use client'

import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { getAgentTypeInfo } from '@/lib/agents'
import { Button } from '@/components/ui/button'
import {
  Bot,
  ChevronDown,
  Search,
  MessageSquarePlus,
  PanelLeft,
  Sparkles,
  Users,
} from 'lucide-react'
import { TYPE_ICON_MAP } from './constants'
import type { Agent } from './types'

export interface ChatComposerHeaderProps {
  agents: Agent[]
  currentAgent: Agent | null
  currentTitle: string
  subtitle?: string
  groupMode?: boolean
  newChatLabel?: string
  extraActions?: ReactNode
  onToggleHistory: () => void
  onAgentChange: (id: string) => void
  onNewChat: () => void
  onToggleSearch?: () => void
  searchOpen?: boolean
  onOpenPersonal?: () => void
  personalOpen?: boolean
}

export function ChatComposerHeader({
  agents,
  currentAgent,
  currentTitle,
  subtitle,
  groupMode = false,
  newChatLabel = '新对话',
  extraActions,
  onToggleHistory,
  onAgentChange,
  onNewChat,
  onToggleSearch,
  searchOpen,
  onOpenPersonal,
  personalOpen,
}: ChatComposerHeaderProps) {
  const agentInfo = currentAgent ? getAgentTypeInfo(currentAgent.type) : null
  const Icon = currentAgent ? TYPE_ICON_MAP[agentInfo?.icon ?? 'Bot'] ?? Bot : Bot

  return (
    <header className="relative z-30 flex h-[58px] shrink-0 items-center gap-2 border-b border-border/50 bg-background/88 px-3 backdrop-blur-xl sm:px-5">
      <Button
        variant="ghost"
        size="icon"
        className="h-8 w-8 shrink-0 rounded-xl text-muted-foreground"
        onClick={onToggleHistory}
        aria-label="打开历史对话"
        title="历史对话"
      >
        <PanelLeft className="h-4 w-4" />
      </Button>

      <div className="flex min-w-0 flex-1 items-center gap-2">
        {groupMode ? (
          <div className="flex h-8 items-center gap-2 rounded-xl bg-violet-500/10 px-2.5 text-violet-700 dark:text-violet-300">
            <span className="flex h-5 w-5 items-center justify-center rounded-lg bg-gradient-to-br from-violet-500 to-purple-600 text-white">
              <Users className="h-3 w-3" />
            </span>
            <span className="whitespace-nowrap text-[11px] font-medium">协作空间</span>
          </div>
        ) : (
          <label className="relative flex h-8 min-w-0 max-w-[240px] items-center rounded-xl border border-transparent transition-colors hover:border-border/70 hover:bg-muted/40 focus-within:border-emerald-500/40">
            {currentAgent && (
              <span className={cn('pointer-events-none ml-2 flex h-5 w-5 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br text-white', agentInfo?.gradient)}>
                <Icon className="h-3 w-3" />
              </span>
            )}
            <select
              value={currentAgent?.id ?? ''}
              onChange={(event) => onAgentChange(event.target.value)}
              className="h-full w-full min-w-0 appearance-none bg-transparent px-2 text-[12px] font-medium outline-none"
              aria-label="选择智能体"
            >
              {agents.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.name}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none mr-2 h-3 w-3 shrink-0 text-muted-foreground" />
          </label>
        )}

        <span className="hidden h-4 w-px bg-border sm:block" />
        <div className="hidden min-w-0 flex-1 sm:block">
          <div className="truncate text-[13px] font-medium">{currentTitle || '新对话'}</div>
          {(subtitle || currentAgent?.description) && (
            <div className="truncate text-[10px] text-muted-foreground">
              {subtitle || currentAgent?.description}
            </div>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        {extraActions}
        {onToggleSearch && (
          <Button
            variant={searchOpen ? 'default' : 'ghost'}
            size="icon"
            className={cn('h-8 w-8 rounded-xl', searchOpen && 'bg-emerald-600 text-white hover:bg-emerald-700')}
            onClick={onToggleSearch}
            aria-label="搜索当前对话"
            title="搜索当前对话 (Ctrl/Cmd+F)"
          >
            <Search className="h-4 w-4" />
          </Button>
        )}
        {onOpenPersonal && currentAgent?.type === 'personal' && (
          <Button
            variant={personalOpen ? 'default' : 'ghost'}
            size="sm"
            className={cn(
              'h-8 gap-1.5 rounded-xl px-2.5 text-[11px]',
              personalOpen ? 'bg-cyan-600 text-white hover:bg-cyan-700' : 'text-cyan-700 hover:bg-cyan-500/10 dark:text-cyan-300'
            )}
            onClick={onOpenPersonal}
            title="Personal 助手坞"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Personal</span>
          </Button>
        )}
        <Button
          size="sm"
          variant="outline"
          className="h-8 gap-1.5 rounded-xl border-border/70 px-2.5 text-[11px]"
          onClick={onNewChat}
          title="新建对话 (Ctrl/Cmd+Shift+O)"
        >
          <MessageSquarePlus className="h-3.5 w-3.5" />
          <span className="hidden md:inline">{newChatLabel}</span>
        </Button>
      </div>
    </header>
  )
}
