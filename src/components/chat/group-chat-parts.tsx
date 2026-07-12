// 群聊相关展示组件：群聊会话卡片、群聊消息气泡、群聊打字指示器、群聊空状态

import { cn } from '@/lib/utils'
import { getAgentTypeInfo } from '@/lib/agents'
import { Button } from '@/components/ui/button'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { MessageContent } from '@/components/chat/message-content'
import {
  Bot,
  Users,
  MessageSquare,
  Clock,
  Settings,
  MoreVertical,
  Trash2,
  AlertTriangle,
  Loader2,
  Plus,
  Copy,
} from 'lucide-react'
import { toast } from 'sonner'
import { TYPE_ICON_MAP, formatTime } from './constants'
import type { GroupConversation, GroupMessage, GroupAgent } from './types'

// ====================================================
// 群聊会话卡片（左侧栏列表项）
// ====================================================
export function GroupConvCard({
  conv,
  active,
  onSelect,
  onDelete,
  onManage,
}: {
  conv: GroupConversation
  active: boolean
  onSelect: () => void
  onDelete: () => void
  onManage: () => void
}) {
  return (
    <div
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onSelect()
        }
      }}
      role="button"
      tabIndex={0}
      aria-label={`打开群聊 ${conv.title}（${conv.agents.length} 个智能体，${conv.messageCount} 条消息）`}
      className={cn(
        'group relative w-full rounded-lg border p-2.5 text-left cursor-pointer transition-all outline-none focus-visible:ring-2 focus-visible:ring-violet-500/40',
        active
          ? 'border-violet-500/50 bg-violet-500/10'
          : 'border-transparent hover:border-border hover:bg-accent/50'
      )}
    >
      <div className="flex items-start gap-2">
        {/* 重叠 agent 头像组 */}
        <div className="mt-0.5 flex shrink-0 -space-x-1.5" aria-hidden="true">
          {conv.agents.length === 0 ? (
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-muted text-muted-foreground ring-1 ring-background">
              <Users className="h-3 w-3" />
            </span>
          ) : (
            <>
              {conv.agents.slice(0, 3).map((a, i) => {
                const info = getAgentTypeInfo(a.type)
                const Icon = TYPE_ICON_MAP[info.icon] ?? Bot
                return (
                  <span
                    key={a.id}
                    className={cn(
                      'flex h-6 w-6 items-center justify-center rounded-full bg-gradient-to-br text-white ring-1 ring-background',
                      info.gradient
                    )}
                    style={{ zIndex: 10 - i }}
                    title={a.name}
                  >
                    <Icon className="h-3 w-3" />
                  </span>
                )
              })}
              {conv.agents.length > 3 && (
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-muted text-[10px] text-muted-foreground ring-1 ring-background">
                  +{conv.agents.length - 3}
                </span>
              )}
            </>
          )}
        </div>
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="text-xs font-medium truncate">{conv.title}</p>
          {conv.lastMessage ? (
            <p className="text-[10px] text-muted-foreground truncate">
              <span className="text-foreground/60">
                {conv.lastMessage.role === 'user' ? '你' : conv.lastMessage.agentName}:
              </span>{' '}
              {conv.lastMessage.content}
            </p>
          ) : (
            <p className="text-[10px] text-muted-foreground italic truncate">暂无消息</p>
          )}
          <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
            <span className="inline-flex items-center gap-0.5">
              <MessageSquare className="h-2.5 w-2.5" />
              {conv.messageCount}
            </span>
            <span className="inline-flex items-center gap-0.5">
              <Clock className="h-2.5 w-2.5" />
              {formatTime(conv.updatedAt)}
            </span>
          </div>
        </div>
        {/* 更多操作下拉 */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              onClick={(e) => e.stopPropagation()}
              className="opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-foreground p-0.5 shrink-0 rounded outline-none focus-visible:ring-2 focus-visible:ring-violet-500/40 focus-visible:opacity-100"
              aria-label={`更多操作：${conv.title}`}
            >
              <MoreVertical className="h-3.5 w-3.5" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
            <DropdownMenuItem onClick={onManage} {...{} as any}>
              <Settings className="h-3.5 w-3.5" />
              管理 / 重命名
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={onDelete} {...{} as any}>
              <Trash2 className="h-3.5 w-3.5" />
              删除群聊
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  )
}

// ====================================================
// 群聊消息气泡
// ====================================================
export function GroupMessageBubble({
  message,
  agentType,
}: {
  message: GroupMessage
  agentType: string
}) {
  const isUser = message.role === 'user'
  const isFailed = message.status === 'failed' || message.content.startsWith('⚠️')
  const info = getAgentTypeInfo(agentType)
  const Icon = TYPE_ICON_MAP[info.icon] ?? Bot
  // 头像首字母（agent 名首字）
  const initial = message.agentName ? message.agentName.charAt(0).toUpperCase() : '?'

  const handleCopy = () => {
    navigator.clipboard.writeText(message.content)
    toast.success('已复制')
  }

  return (
    <div className={cn('group flex gap-2.5 stagger-in', isUser ? 'flex-row-reverse' : 'flex-row')}>
      <Avatar className="h-7 w-7 shrink-0 shadow-sm">
        {isUser ? (
          <AvatarFallback className="bg-muted text-muted-foreground text-[10px]">你</AvatarFallback>
        ) : (
          <AvatarFallback
            className={cn(
              'bg-gradient-to-br text-white text-[10px] font-semibold',
              info.gradient
            )}
          >
            {initial}
          </AvatarFallback>
        )}
      </Avatar>
      <div className={cn('max-w-[78%] space-y-1 relative', isUser && 'items-end')}>
        <div
          className={cn(
            'text-[10px] text-muted-foreground px-1 flex items-center gap-1.5',
            isUser ? 'justify-end' : 'justify-start'
          )}
        >
          {!isUser && (
            <span className={cn('flex h-3 w-3 items-center justify-center rounded-full bg-gradient-to-br text-white', info.gradient)}>
              <Icon className="h-2 w-2" />
            </span>
          )}
          <span>{isUser ? '你' : message.agentName}</span>
          {message.createdAt && <span>· {formatTime(message.createdAt)}</span>}
          {isFailed && <AlertTriangle className="h-2.5 w-2.5 text-rose-500" />}
        </div>
        <div
          className={cn(
            'rounded-xl px-3 py-2 text-sm break-words',
            isUser
              ? 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white rounded-tr-sm whitespace-pre-wrap'
              : isFailed
                ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border border-rose-500/30 rounded-tl-sm'
                : 'bg-muted text-foreground rounded-tl-sm border border-border/50'
          )}
        >
          {isUser ? message.content : (
            message.isStreaming && !message.content && !message.thinking ? (
              <div className="flex items-center gap-1 py-2">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500/60 animate-pulse" style={{ animationDelay: '0ms' }} />
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500/60 animate-pulse" style={{ animationDelay: '150ms' }} />
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500/60 animate-pulse" style={{ animationDelay: '300ms' }} />
              </div>
            ) : (
              <MessageContent content={message.content} thinking={message.thinking} isStreaming={message.isStreaming} toolCalls={message.toolCalls} truncated={message.truncated} />
            )
          )}
        </div>
        {/* 复制按钮（hover 显示） */}
        {!message.isStreaming && (
          <div className={cn('absolute -bottom-7 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity', isUser ? 'right-0' : 'left-0')}>
            <Button size="icon" variant="ghost" className="h-6 w-6" onClick={handleCopy} title="复制" aria-label="复制消息">
              <Copy className="h-3 w-3" />
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}

// ====================================================
// 群聊打字指示器
// ====================================================
export function GroupTypingIndicator({ agents }: { agents: GroupAgent[] }) {
  return (
    <div className="flex flex-col gap-2 stagger-in">
      <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground px-1">
        <Loader2 className="h-3 w-3 animate-spin text-violet-500" />
        <span>{agents.length} 个智能体正在依次思考…</span>
      </div>
      <div className="flex gap-2.5">
        <Avatar className="h-7 w-7 shrink-0">
          <AvatarFallback className="bg-muted">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
          </AvatarFallback>
        </Avatar>
        <div className="space-y-1">
          <div className="text-[10px] text-muted-foreground px-1">智能体</div>
          <div className="rounded-xl rounded-tl-sm border border-border/50 bg-muted px-3 py-2.5 flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-violet-500 animate-bounce [animation-delay:-0.3s]" />
            <span className="h-1.5 w-1.5 rounded-full bg-violet-500 animate-bounce [animation-delay:-0.15s]" />
            <span className="h-1.5 w-1.5 rounded-full bg-violet-500 animate-bounce" />
          </div>
        </div>
      </div>
    </div>
  )
}

// ====================================================
// 群聊空状态（未选择/无群聊时）
// ====================================================
export function EmptyGroupChat({
  hasConversations,
  onCreate,
}: {
  hasConversations: boolean
  onCreate: () => void
}) {
  return (
    <div className="flex h-full items-center justify-center p-6">
      <div className="w-full max-w-md space-y-6 text-center">
        <div className="space-y-3">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500 to-purple-600 text-white shadow-lg">
            <Users className="h-8 w-8" />
          </div>
          <div className="space-y-1">
            <h3 className="text-lg font-semibold">多智能体群聊</h3>
            <p className="text-xs text-muted-foreground">
              {hasConversations
                ? '从左侧选择一个群聊会话，或新建一个'
                : '创建你的第一个群聊，多个智能体将依次回复你'}
            </p>
          </div>
        </div>
        <Button
          onClick={onCreate}
          className="bg-gradient-to-br from-violet-500 to-purple-600 hover:from-violet-600 hover:to-purple-700 text-white"
        >
          <Plus className="h-4 w-4 mr-1" />
          新建群聊
        </Button>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-left">
          {[
            { title: '多视角对比', desc: '同一问题，多个智能体从不同专业角度给出回复' },
            { title: '上下文感知', desc: '后发言的智能体能看到前面智能体的回复，避免重复' },
            { title: '持久化存储', desc: '所有消息存入数据库，随时回看历史' },
          ].map((f, i) => (
            <div key={i} className="rounded-lg border border-border bg-card/40 p-2.5 text-[10px]">
              <p className="font-semibold mb-1">{f.title}</p>
              <p className="text-muted-foreground leading-relaxed">{f.desc}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
