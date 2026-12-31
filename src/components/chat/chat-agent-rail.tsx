'use client'

import { cn } from '@/lib/utils'
import { getAgentTypeInfo } from '@/lib/agents'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Button } from '@/components/ui/button'
import { TYPE_ICON_MAP } from './constants'
import { Bot, LayoutGrid, Plus, Sparkles, Users } from 'lucide-react'
import type { Agent } from './types'

export interface ChatAgentRailProps {
  agents: Agent[]
  currentAgentId: string
  groupMode: boolean
  onModeChange: (groupMode: boolean) => void
  onAgentChange: (id: string) => void
  onCreateAgent: () => void
}

export function ChatAgentRail({
  agents,
  currentAgentId,
  groupMode,
  onModeChange,
  onAgentChange,
  onCreateAgent,
}: ChatAgentRailProps) {
  const personalAgents = agents.filter((agent) => agent.type === 'personal')
  const standardAgents = agents.filter((agent) => agent.type !== 'personal')

  const renderAgent = (agent: Agent) => {
    const info = getAgentTypeInfo(agent.type)
    const Icon = TYPE_ICON_MAP[info.icon] ?? Bot
    const active = !groupMode && agent.id === currentAgentId
    return (
      <button
        key={agent.id}
        type="button"
        onClick={() => {
          onModeChange(false)
          onAgentChange(agent.id)
        }}
        title={`${agent.name} · ${info.label}`}
        aria-label={`切换到智能体 ${agent.name}`}
        aria-pressed={active}
        className={cn(
          'group relative mx-auto flex h-11 w-11 items-center justify-center rounded-2xl transition-all duration-200',
          'outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50',
          active
            ? 'scale-105 bg-gradient-to-br text-white shadow-lg shadow-emerald-500/20'
            : 'bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground',
          active && info.gradient
        )}
      >
        <Icon className="h-4.5 w-4.5" />
        {agent.type === 'personal' && (
          <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-background bg-cyan-400" />
        )}
        {active && (
          <span className="absolute -left-[13px] h-6 w-1 rounded-r-full bg-emerald-500" />
        )}
      </button>
    )
  }

  return (
    <nav
      aria-label="智能体导航"
      className="hidden w-[76px] shrink-0 flex-col items-center border-r border-border/60 bg-gradient-to-b from-muted/30 via-background to-muted/20 py-3 lg:flex"
    >
      <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-slate-900 to-slate-700 text-white shadow-lg dark:from-white dark:to-slate-300 dark:text-slate-900">
        <LayoutGrid className="h-4.5 w-4.5" />
      </div>

      <div className="mb-2 h-px w-8 bg-border/70" />

      <ScrollArea className="min-h-0 flex-1">
        <div className="flex flex-col gap-2 py-1">
          {personalAgents.length > 0 && (
            <>
              <div className="mx-auto flex h-6 items-center gap-1 text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">
                <Sparkles className="h-3 w-3 text-cyan-500" />
              </div>
              {personalAgents.map(renderAgent)}
              {standardAgents.length > 0 && <div className="mx-auto my-1 h-px w-6 bg-border/70" />}
            </>
          )}
          {standardAgents.map(renderAgent)}
        </div>
      </ScrollArea>

      <div className="mt-2 flex flex-col gap-2">
        <button
          type="button"
          onClick={() => onModeChange(!groupMode)}
          title={groupMode ? '切换到单聊' : '切换到群聊'}
          aria-label={groupMode ? '切换到单聊' : '切换到群聊'}
          aria-pressed={groupMode}
          className={cn(
            'flex h-10 w-10 items-center justify-center rounded-2xl transition-all outline-none focus-visible:ring-2 focus-visible:ring-violet-500/50',
            groupMode
              ? 'bg-violet-500 text-white shadow-lg shadow-violet-500/20'
              : 'bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground'
          )}
        >
          {groupMode ? <Users className="h-4.5 w-4.5" /> : <Bot className="h-4.5 w-4.5" />}
        </button>
        <Button
          size="icon"
          variant="outline"
          onClick={onCreateAgent}
          title="新建智能体"
          aria-label="新建智能体"
          className="h-10 w-10 rounded-2xl border-dashed"
        >
          <Plus className="h-4 w-4" />
        </Button>
      </div>
    </nav>
  )
}
