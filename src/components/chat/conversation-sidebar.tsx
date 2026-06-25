// 会话侧边栏：模式切换 + 智能体选择 + 单聊会话列表 + 群聊会话列表（桌面 aside / 移动 Sheet）

import { cn } from '@/lib/utils'
import { getAgentTypeInfo } from '@/lib/agents'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { EmptyState, SectionSkeleton } from '@/components/ui/feedback'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Plus, MessageSquare, Bot, Users, Hash, Clock, Trash2 } from 'lucide-react'
import { GroupConvCard } from './group-chat-parts'
import { TYPE_ICON_MAP, formatTime } from './constants'
import type { Agent, Conversation, GroupConversation } from './types'

export interface ConversationSidebarProps {
  // 模式
  groupMode: boolean
  onModeChange: (mode: boolean) => void
  // 单聊
  agents: Agent[]
  currentAgent: Agent
  onAgentChange: (id: string) => void
  onNewConversation: () => void
  conversations: Conversation[]
  loadingConvs: boolean
  selectedConversationId: string | null
  onSelectConversation: (id: string) => void
  onDeleteConversation: (id: string) => void
  // 群聊
  groupConversations: GroupConversation[]
  loadingGroupConvs: boolean
  selectedGroupConvId: string | null
  onSelectGroupConversation: (id: string) => void
  onDeleteGroupConversation: (id: string) => void
  onManageGroup: (conv: GroupConversation) => void
  onCreateGroup: () => void
  // 移动端抽屉
  isMobile: boolean
  mobileSidebarOpen: boolean
  onMobileSidebarOpenChange: (open: boolean) => void
}

export function ConversationSidebar({
  groupMode,
  onModeChange,
  agents,
  currentAgent,
  onAgentChange,
  onNewConversation,
  conversations,
  loadingConvs,
  selectedConversationId,
  onSelectConversation,
  onDeleteConversation,
  groupConversations,
  loadingGroupConvs,
  selectedGroupConvId,
  onSelectGroupConversation,
  onDeleteGroupConversation,
  onManageGroup,
  onCreateGroup,
  isMobile,
  mobileSidebarOpen,
  onMobileSidebarOpenChange,
}: ConversationSidebarProps) {
  const agentInfo = getAgentTypeInfo(currentAgent.type)
  const AgentIcon = TYPE_ICON_MAP[agentInfo.icon] ?? Bot

  const renderSidebarContent = () => (
    <>
      {/* 模式切换：单聊 / 群聊 */}
      <div className="p-3 border-b border-border">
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
            className={cn('flex-1 flex items-center justify-center gap-1 rounded px-2 py-1 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40',
              !groupMode ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}
          >
            <Bot className="h-3 w-3" /> 单智能体
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={groupMode}
            onClick={() => onModeChange(true)}
            className={cn('flex-1 flex items-center justify-center gap-1 rounded px-2 py-1 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-violet-500/40',
              groupMode ? 'bg-violet-500 text-white' : 'text-muted-foreground hover:text-foreground')}
          >
            <Users className="h-3 w-3" /> 群聊
          </button>
        </div>
      </div>

      {/* 单聊模式：智能体选择 + 会话列表 */}
      {!groupMode && (
      <div className="p-3 border-b border-border space-y-2">
        <Select value={currentAgent.id} onValueChange={onAgentChange}>
          <SelectTrigger className="h-9" aria-label="选择智能体">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {agents.map((a) => {
              const info = getAgentTypeInfo(a.type)
              const Icon = TYPE_ICON_MAP[info.icon] ?? Bot
              return (
                <SelectItem key={a.id} value={a.id}>
                  <span className="inline-flex items-center gap-2">
                    <span
                      className={cn(
                        'flex h-4 w-4 items-center justify-center rounded bg-gradient-to-br text-white',
                        info.gradient
                      )}
                    >
                      <Icon className="h-2.5 w-2.5" />
                    </span>
                    <span className="truncate">{a.name}</span>
                  </span>
                </SelectItem>
              )
            })}
          </SelectContent>
        </Select>

        <Button
          onClick={onNewConversation}
          size="sm"
          className="w-full h-8 bg-gradient-to-br from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white focus-visible:ring-2 focus-visible:ring-emerald-500/40"
        >
          <Plus className="h-3.5 w-3.5 mr-1" />
          新建会话
        </Button>
      </div>
      )}

      {/* 群聊模式：新建群聊按钮 */}
      {groupMode && (
        <div className="p-3 border-b border-border">
          <Button
            onClick={onCreateGroup}
            size="sm"
            className="w-full h-8 bg-gradient-to-br from-violet-500 to-purple-600 hover:from-violet-600 hover:to-purple-700 text-white focus-visible:ring-2 focus-visible:ring-violet-500/40"
          >
            <Plus className="h-3.5 w-3.5 mr-1" />
            新建群聊
          </Button>
        </div>
      )}

        {/* 会话列表（单智能体 / 群聊 条件渲染） */}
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
                  description="点击上方按钮新建一个群聊，邀请多个智能体协作"
                  action={
                    <Button
                      size="sm"
                      onClick={onCreateGroup}
                      className="h-7 gap-1 bg-gradient-to-br from-violet-500 to-purple-600 hover:from-violet-600 hover:to-purple-700 text-white focus-visible:ring-2 focus-visible:ring-violet-500/40"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      新建群聊
                    </Button>
                  }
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
            ) : loadingConvs ? (
              <SectionSkeleton rows={4} className="p-3" />
            ) : conversations.length === 0 ? (
              <EmptyState
                compact
                icon={<MessageSquare className="h-6 w-6" />}
                title="暂无会话"
                description="点击下方按钮开始一段新对话"
                action={
                  <Button
                    size="sm"
                    onClick={onNewConversation}
                    className="h-7 gap-1 bg-gradient-to-br from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white focus-visible:ring-2 focus-visible:ring-emerald-500/40"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    新建会话
                  </Button>
                }
              />
            ) : (
              <div className="p-2 space-y-1">
                {conversations.map((conv) => {
                  const active = conv.id === selectedConversationId
                  return (
                    <div
                      key={conv.id}
                      onClick={() => onSelectConversation(conv.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          onSelectConversation(conv.id)
                        }
                      }}
                      role="button"
                      tabIndex={0}
                      aria-label={`打开会话 ${conv.title}`}
                      className={cn(
                        'group relative w-full rounded-lg border p-2.5 text-left cursor-pointer transition-all outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40',
                        active
                          ? 'border-emerald-500/50 bg-emerald-500/10'
                          : 'border-transparent hover:border-border hover:bg-accent/50'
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
                            onDeleteConversation(conv.id)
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
    </>
  )

  return (
    <>
      {/* ============ 左侧栏（桌面） ============ */}
      <aside className="hidden lg:flex flex-col rounded-xl border border-border bg-card/50 overflow-hidden">
        {renderSidebarContent()}
      </aside>

      {/* ============ 左侧栏（移动端抽屉） ============ */}
      <Sheet open={isMobile && mobileSidebarOpen} onOpenChange={onMobileSidebarOpenChange}>
        <SheetContent
          side="left"
          className="w-[85%] max-w-xs p-0 flex flex-col gap-0"
          aria-describedby="mobile-sidebar-desc"
        >
          <SheetHeader className="sr-only">
            <SheetTitle>会话列表</SheetTitle>
            <SheetDescription id="mobile-sidebar-desc">
              选择一个会话或新建对话，点击任一会话即可关闭抽屉
            </SheetDescription>
          </SheetHeader>
          <div className="flex flex-col flex-1 overflow-hidden bg-card/50">
            {renderSidebarContent()}
          </div>
        </SheetContent>
      </Sheet>
    </>
  )
}
