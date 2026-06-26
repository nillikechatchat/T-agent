// 智能体列表组件：三栏布局左栏，替代原下拉 Select
// 单聊模式展示智能体卡片列表，群聊模式展示群聊会话列表

import { cn } from '@/lib/utils'
import { getAgentTypeInfo } from '@/lib/agents'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Button } from '@/components/ui/button'
import { EmptyState, SectionSkeleton } from '@/components/ui/feedback'
import { Plus, Bot, Users } from 'lucide-react'
import { GroupConvCard } from './group-chat-parts'
import { TYPE_ICON_MAP } from './constants'
import type { Agent, GroupConversation } from './types'

export interface AgentListProps {
  // 单聊模式
  agents: Agent[]
  currentAgentId: string
  onAgentChange: (id: string) => void
  // 群聊模式
  groupMode: boolean
  onModeChange: (mode: boolean) => void
  groupConversations: GroupConversation[]
  loadingGroupConvs: boolean
  selectedGroupConvId: string | null
  onSelectGroupConversation: (id: string) => void
  onDeleteGroupConversation: (id: string) => void
  onManageGroup: (conv: GroupConversation) => void
  onCreateGroup: () => void
  // 新建智能体
  onCreateAgent: () => void
}

export function AgentList({
  agents,
  currentAgentId,
  onAgentChange,
  groupMode,
  onModeChange,
  groupConversations,
  loadingGroupConvs,
  selectedGroupConvId,
  onSelectGroupConversation,
  onDeleteGroupConversation,
  onManageGroup,
  onCreateGroup,
  onCreateAgent,
}: AgentListProps) {
  return (
    <div className="flex h-full flex-col rounded-xl border border-border bg-card/50 overflow-hidden">
      {/* 顶部：标题 + 模式切换 Tab */}
      <div className="p-3 border-b border-border space-y-2.5">
        <div className="flex items-center gap-1.5 px-0.5">
          {groupMode ? (
            <Users className="h-3.5 w-3.5 text-violet-500" />
          ) : (
            <Bot className="h-3.5 w-3.5 text-emerald-500" />
          )}
          <h2 className="text-xs font-semibold tracking-wide text-foreground/80">
            {groupMode ? '群聊' : '智能体'}
          </h2>
        </div>
        <div
          className="flex items-center gap-1 rounded-lg border border-border bg-muted/30 p-0.5"
          role="tablist"
          aria-label="对话模式切换"
        >
          <button
            type="button"
            role="tab"
            aria-selected={!groupMode}
            onClick={() => onModeChange(false)}
            className={cn(
              'flex-1 flex items-center justify-center gap-1 rounded px-2 py-1 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40',
              !groupMode ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            <Bot className="h-3 w-3" /> 单聊
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={groupMode}
            onClick={() => onModeChange(true)}
            className={cn(
              'flex-1 flex items-center justify-center gap-1 rounded px-2 py-1 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-violet-500/40',
              groupMode ? 'bg-violet-500 text-white' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            <Users className="h-3 w-3" /> 群聊
          </button>
        </div>
      </div>

      {/* 列表区域 */}
      <div className="flex-1 min-h-0">
        <ScrollArea className="h-full">
          {groupMode ? (
            /* 群聊会话列表 */
            loadingGroupConvs ? (
              <SectionSkeleton rows={4} className="p-3" />
            ) : groupConversations.length === 0 ? (
              <EmptyState
                compact
                icon={<Users className="h-6 w-6" />}
                title="暂无群聊"
                description="点击下方按钮新建一个群聊，邀请多个智能体协作"
              />
            ) : (
              <div className="p-2 space-y-1">
                {groupConversations.map((conv) => (
                  <GroupConvCard
                    key={conv.id}
                    conv={conv}
                    active={conv.id === selectedGroupConvId}
                    onSelect={() => onSelectGroupConversation(conv.id)}
                    onDelete={() => onDeleteGroupConversation(conv.id)}
                    onManage={() => onManageGroup(conv)}
                  />
                ))}
              </div>
            )
          ) : (
            /* 智能体卡片列表 */
            agents.length === 0 ? (
              <EmptyState
                compact
                icon={<Bot className="h-6 w-6" />}
                title="暂无智能体"
                description="点击下方按钮创建你的第一个智能体"
              />
            ) : (
              <div className="p-2 space-y-1">
                {agents.map((a) => {
                  const info = getAgentTypeInfo(a.type)
                  const Icon = TYPE_ICON_MAP[info.icon] ?? Bot
                  const active = a.id === currentAgentId
                  return (
                    <div
                      key={a.id}
                      onClick={() => onAgentChange(a.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          onAgentChange(a.id)
                        }
                      }}
                      role="button"
                      tabIndex={0}
                      aria-label={`选择智能体 ${a.name}`}
                      aria-pressed={active}
                      className={cn(
                        'group relative w-full rounded-lg border p-2.5 text-left cursor-pointer transition-all outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40',
                        active
                          ? 'border-emerald-500/50 bg-emerald-500/10'
                          : 'border-transparent hover:border-border hover:bg-accent/50'
                      )}
                    >
                      <div className="flex items-start gap-2">
                        <span
                          className={cn(
                            'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-gradient-to-br text-white shadow-sm',
                            info.gradient
                          )}
                        >
                          <Icon className="h-3.5 w-3.5" />
                        </span>
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <p className="text-xs font-medium truncate">{a.name}</p>
                          <p className="text-[10px] text-muted-foreground truncate">
                            {a.description || info.description}
                          </p>
                        </div>
                        <span className="shrink-0 rounded bg-muted/60 px-1.5 py-0.5 text-[10px] text-muted-foreground">
                          {info.label}
                        </span>
                      </div>
                    </div>
                  )
                })}
              </div>
            )
          )}
        </ScrollArea>
      </div>

      {/* 底部固定新建按钮 */}
      <div className="p-3 border-t border-border">
        {groupMode ? (
          <Button
            onClick={onCreateGroup}
            size="sm"
            className="w-full h-8 bg-gradient-to-br from-violet-500 to-purple-600 hover:from-violet-600 hover:to-purple-700 text-white focus-visible:ring-2 focus-visible:ring-violet-500/40"
          >
            <Plus className="h-3.5 w-3.5 mr-1" />
            新建群聊
          </Button>
        ) : (
          <Button
            onClick={onCreateAgent}
            size="sm"
            className="w-full h-8 bg-gradient-to-br from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white focus-visible:ring-2 focus-visible:ring-emerald-500/40"
          >
            <Plus className="h-3.5 w-3.5 mr-1" />
            新建智能体
          </Button>
        )}
      </div>
    </div>
  )
}
