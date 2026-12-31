// 单聊消息相关展示组件：消息气泡、打字指示器、欢迎区、空消息快捷提示

import { memo, useCallback, useState } from 'react'
import { cn } from '@/lib/utils'
import { getAgentTypeInfo, type AgentType } from '@/lib/agents'
import { Button } from '@/components/ui/button'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { MessageContent } from '@/components/chat/message-content'
import { MessageContextMenu } from '@/components/chat/message-context-menu'
import { Bot, Sparkles, ArrowRight, Copy, RotateCcw } from 'lucide-react'
import { toast } from 'sonner'
import { TYPE_ICON_MAP, SUGGESTIONS, formatTime } from './constants'
import type { Message } from './types'

// ====================================================
// 单条消息气泡
// ----------------------------------------------------
// 性能优化（编程之禅·简洁 / 系统之美·单一职责）：
//   1. React.memo 包裹 → 流式 token 触发 setMessages 时，
//      仅 content 变化的消息（正在 streaming 的）会重渲染，
//      历史消息浅比较相等直接跳过，避免全量消息列表重算。
//   2. onResend 改为接收 message 参数 + 父组件 useCallback 稳定化，
//      避免每次渲染创建新闭包导致 memo 失效。
// ====================================================
export const MessageBubble = memo(function MessageBubble({
  message,
  agentName,
  agentType,
  onResend,
  onRegenerate,
  onDelete,
  onHITLDecision,
}: {
  message: Message
  agentName: string
  agentType: string
  onResend?: (message: Message) => void
  onRegenerate?: (message: Message) => void
  onDelete?: (messageId: string) => void
  onHITLDecision?: (snapshotId: string, decision: 'approved' | 'rejected') => Promise<void>
}) {
  const isUser = message.role === 'user'
  const info = getAgentTypeInfo(agentType)
  const Icon = TYPE_ICON_MAP[info.icon] ?? Bot
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null)

  const handleCopy = useCallback(() => {
    navigator.clipboard.writeText(message.content)
    toast.success('已复制')
  }, [message.content])

  const handleResend = useCallback(() => {
    onResend?.(message)
  }, [onResend, message])

  const handleRegenerate = useCallback(() => {
    onRegenerate?.(message)
  }, [onRegenerate, message])

  const handleContextMenu = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    const x = Math.min(e.clientX, window.innerWidth - 150)
    const y = Math.min(e.clientY, window.innerHeight - 150)
    setContextMenu({ x, y })
  }, [])

  const closeContextMenu = useCallback(() => setContextMenu(null), [])

  return (
    <div className={cn('group flex gap-2.5 stagger-in', isUser ? 'flex-row-reverse' : 'flex-row')} onContextMenu={handleContextMenu}>
      {/* 右键菜单 */}
      {contextMenu && (
        <MessageContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          isUser={isUser}
          onCopy={handleCopy}
          onResend={isUser ? handleResend : undefined}
          onDelete={onDelete ? () => onDelete(message.id) : undefined}
          onClose={closeContextMenu}
        />
      )}
      {/* 头像 */}
      <Avatar className="h-7 w-7 shrink-0 shadow-sm">
        {isUser ? (
          <AvatarFallback className="bg-muted text-muted-foreground text-[10px]">
            你
          </AvatarFallback>
        ) : (
          <AvatarFallback
            className={cn(
              'bg-gradient-to-br text-white text-[10px]',
              info.gradient
            )}
          >
            <Icon className="h-3.5 w-3.5" />
          </AvatarFallback>
        )}
      </Avatar>

      {/* 气泡 */}
      <div className={cn('max-w-[88%] sm:max-w-[78%] space-y-1 relative', isUser && 'items-end')}>
        <div
          className={cn(
            'text-[10px] text-muted-foreground px-1',
            isUser ? 'text-right' : 'text-left'
          )}
        >
          {isUser ? '你' : agentName}
          {message.createdAt && (
            <span className="ml-1.5">· {formatTime(message.createdAt)}</span>
          )}
        </div>
        <div
          className={cn(
            'rounded-xl px-3 py-2 text-sm break-words',
            isUser
              ? 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white rounded-tr-sm whitespace-pre-wrap'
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
              <MessageContent content={message.content} thinking={message.thinking} isStreaming={message.isStreaming} toolCalls={message.toolCalls} truncated={message.truncated} onHITLDecision={onHITLDecision} />
            )
          )}
        </div>
        {/* 操作按钮组（hover 显示） */}
        {!message.isStreaming && (
          <div className={cn('absolute -bottom-7 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity', isUser ? 'right-0' : 'left-0')}>
            <Button size="icon" variant="ghost" className="h-6 w-6" onClick={handleCopy} title="复制" aria-label="复制消息">
              <Copy className="h-3 w-3" />
            </Button>
            {isUser && onResend && (
              <Button size="icon" variant="ghost" className="h-6 w-6" onClick={handleResend} title="重发" aria-label="重发消息">
                <RotateCcw className="h-3 w-3" />
              </Button>
            )}
            {!isUser && onRegenerate && (
              <Button size="icon" variant="ghost" className="h-6 w-6" onClick={handleRegenerate} title={message.truncated ? '继续生成' : '重新生成'} aria-label={message.truncated ? '继续生成' : '重新生成'}>
                <RotateCcw className="h-3 w-3" />
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  )
})

// ====================================================
// 打字指示器
// ====================================================
export function TypingIndicator({
  agentName,
  agentType,
}: {
  agentName: string
  agentType: string
}) {
  const info = getAgentTypeInfo(agentType)
  const Icon = TYPE_ICON_MAP[info.icon] ?? Bot
  return (
    <div className="flex gap-2.5">
      <Avatar className="h-7 w-7 shrink-0 shadow-sm">
        <AvatarFallback
          className={cn('bg-gradient-to-br text-white', info.gradient)}
        >
          <Icon className="h-3.5 w-3.5" />
        </AvatarFallback>
      </Avatar>
      <div className="space-y-1">
        <div className="text-[10px] text-muted-foreground px-1">{agentName} 正在思考…</div>
        <div className="rounded-xl rounded-tl-sm border border-border/50 bg-muted px-3 py-2.5 flex items-center gap-1">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-bounce [animation-delay:-0.3s]" />
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-bounce [animation-delay:-0.15s]" />
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-bounce" />
        </div>
      </div>
    </div>
  )
}

// ====================================================
// 未选会话时的欢迎区
// ====================================================
export function EmptyChat({
  agentName,
  agentType,
  onPick,
}: {
  agentName: string
  agentType: string
  onPick: (text: string) => void
}) {
  const info = getAgentTypeInfo(agentType)
  const Icon = TYPE_ICON_MAP[info.icon] ?? Bot
  const suggestions = SUGGESTIONS[agentType as AgentType] ?? SUGGESTIONS.assistant

  return (
    <div className="flex h-full items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md space-y-6 text-center">
        <div className="space-y-3">
          <div
            className={cn(
              'mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br text-white shadow-lg',
              info.gradient
            )}
            aria-hidden="true"
          >
            <Icon className="h-8 w-8" />
          </div>
          <div className="space-y-1">
            <h3 className="text-lg font-semibold">与 {agentName} 开始对话</h3>
            <p className="text-xs text-muted-foreground">{info.description}</p>
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-[11px] uppercase tracking-wide text-muted-foreground">建议提示词</p>
          <div className="grid gap-2">
            {suggestions.map((s, i) => (
              <button
                key={i}
                type="button"
                onClick={() => onPick(s)}
                aria-label={`使用建议提示词：${s}`}
                className="group flex items-center gap-2 rounded-lg border border-border bg-card/50 p-2.5 text-left text-xs transition-all hover:border-emerald-500/40 hover:bg-emerald-500/5 outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40"
              >
                <Sparkles className="h-3.5 w-3.5 text-emerald-500 shrink-0" aria-hidden="true" />
                <span className="flex-1">{s}</span>
                <ArrowRight className="h-3 w-3 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity" aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

// ====================================================
// 会话已选但无消息时的快捷提示
// ====================================================
export function EmptyMessages({
  agentName,
  agentType,
  onPick,
}: {
  agentName: string
  agentType: string
  onPick: (text: string) => void
}) {
  const suggestions = SUGGESTIONS[agentType as AgentType] ?? SUGGESTIONS.assistant
  return (
    <div className="space-y-3 py-4">
      <p className="text-center text-xs text-muted-foreground">
        欢迎和 {agentName} 开始全新对话，试试这些：
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        {suggestions.map((s, i) => (
          <button
            key={i}
            type="button"
            onClick={() => onPick(s)}
            aria-label={`使用建议提示词：${s}`}
            className="group rounded-lg border border-border bg-card/40 p-3 text-left text-xs transition-all hover:border-emerald-500/40 hover:bg-emerald-500/5 outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40"
          >
            <Sparkles className="h-3.5 w-3.5 text-emerald-500 mb-1.5" aria-hidden="true" />
            <p className="leading-snug">{s}</p>
          </button>
        ))}
      </div>
    </div>
  )
}
