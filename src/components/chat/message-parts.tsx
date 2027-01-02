// 单聊消息相关展示组件：消息气泡、打字指示器、欢迎区、空消息快捷提示

import { memo, useCallback, useState } from 'react'
import { cn } from '@/lib/utils'
import { getAgentTypeInfo, type AgentType } from '@/lib/agents'
import { Button } from '@/components/ui/button'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { MessageContent } from '@/components/chat/message-content'
import { MessageContextMenu } from '@/components/chat/message-context-menu'
import { toCopyableText, hasRichBlocks } from '@/lib/chat-copy-text'
import { Bot, Sparkles, ArrowRight, Copy, RotateCcw, Pencil, Check, X } from 'lucide-react'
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
  agentId,
  onResend,
  onRegenerate,
  onDelete,
  onEdit,
  onHITLDecision,
}: {
  message: Message
  agentName: string
  agentType: string
  agentId?: string | null
  onResend?: (message: Message) => void
  onRegenerate?: (message: Message) => void
  onDelete?: (messageId: string) => void
  onEdit?: (message: Message, nextContent: string) => void
  onHITLDecision?: (snapshotId: string, decision: 'approved' | 'rejected') => Promise<void>
}) {
  const isUser = message.role === 'user'
  const info = getAgentTypeInfo(agentType)
  const Icon = TYPE_ICON_MAP[info.icon] ?? Bot
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(message.content)

  const startEdit = () => {
    setDraft(message.content)
    setEditing(true)
  }

  const cancelEdit = () => {
    setEditing(false)
    setDraft(message.content)
  }

  const submitEdit = () => {
    const next = draft.trim()
    if (!next) {
      toast.error('内容不能为空')
      return
    }
    if (next === message.content.trim()) {
      setEditing(false)
      return
    }
    onEdit?.(message, next)
    setEditing(false)
  }

  const handleCopy = useCallback(() => {
    const text = toCopyableText(message.content)
    navigator.clipboard.writeText(text)
      .then(() => {
        toast.success(hasRichBlocks(message.content) ? '已复制（已移除图表围栏）' : '已复制')
      })
      .catch(() => toast.error('复制失败，请检查浏览器剪贴板权限'))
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
    <div
      className={cn(
        'group flex gap-3 stagger-in',
        isUser ? 'flex-row-reverse' : 'flex-row'
      )}
      onContextMenu={handleContextMenu}
    >
      {/* 右键菜单 */}
      {contextMenu && (
        <MessageContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          isUser={isUser}
          onCopy={handleCopy}
          onResend={isUser ? handleResend : undefined}
          onEdit={isUser && onEdit ? startEdit : undefined}
          onDelete={onDelete ? () => onDelete(message.id) : undefined}
          onClose={closeContextMenu}
        />
      )}
      {/* 头像 */}
      <Avatar className="mt-5 h-8 w-8 shrink-0 shadow-sm">
        {isUser ? (
          <AvatarFallback className="rounded-xl bg-foreground text-[10px] text-background">
            你
          </AvatarFallback>
        ) : (
          <AvatarFallback
            className={cn(
              'rounded-xl bg-gradient-to-br text-[10px] text-white',
              info.gradient
            )}
          >
            <Icon className="h-3.5 w-3.5" />
          </AvatarFallback>
        )}
      </Avatar>

      {/* 气泡 */}
      <div
        className={cn(
          'relative space-y-1',
          isUser ? 'max-w-[88%] items-end sm:max-w-[76%]' : 'max-w-[92%] flex-1 sm:max-w-[84%]'
        )}
      >
        <div
          className={cn(
            'px-1 text-[10px] font-medium text-muted-foreground',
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
            'break-words text-sm',
            isUser
              ? 'whitespace-pre-wrap rounded-2xl rounded-tr-md bg-gradient-to-br from-emerald-500 to-teal-600 px-4 py-2.5 text-white shadow-sm'
              : 'rounded-2xl rounded-tl-md border border-border/55 bg-card/85 px-4 py-3 text-foreground shadow-[0_8px_30px_-24px_rgba(15,23,42,0.5)] backdrop-blur-sm'
          )}
        >
          {isUser ? (
            editing ? (
              <div className="space-y-2">
                <textarea
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  aria-label="编辑消息内容"
                  rows={Math.min(8, Math.max(2, draft.split('\n').length))}
                  className="w-full resize-y rounded-lg border border-white/30 bg-white/15 px-2 py-1.5 text-sm text-white outline-none placeholder:text-white/60 focus:border-white/60"
                />
                <div className="flex items-center justify-end gap-1">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={cancelEdit}
                    className="h-7 gap-1 rounded-lg px-2 text-[11px] text-white/90 hover:bg-white/15 hover:text-white"
                  >
                    <X className="h-3 w-3" />
                    取消
                  </Button>
                  <Button
                    size="sm"
                    onClick={submitEdit}
                    className="h-7 gap-1 rounded-lg bg-white px-2 text-[11px] text-emerald-700 hover:bg-white/90"
                  >
                    <Check className="h-3 w-3" />
                    保存并重发
                  </Button>
                </div>
              </div>
            ) : message.content
          ) : (
            message.isStreaming && !message.content && !message.thinking ? (
              <div className="flex items-center gap-1 py-2">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500/60 animate-pulse" style={{ animationDelay: '0ms' }} />
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500/60 animate-pulse" style={{ animationDelay: '150ms' }} />
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500/60 animate-pulse" style={{ animationDelay: '300ms' }} />
              </div>
            ) : (
              <MessageContent content={message.content} thinking={message.thinking} isStreaming={message.isStreaming} toolCalls={message.toolCalls} truncated={message.truncated} onContinue={message.truncated ? handleRegenerate : undefined} onHITLDecision={onHITLDecision} agentId={agentId} />
            )
          )}
        </div>
        {/* 操作按钮组（hover 显示） */}
        {!message.isStreaming && (
          <div
            className={cn(
              'flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100',
              isUser ? 'justify-end' : 'justify-start'
            )}
          >
            <Button size="sm" variant="ghost" className="h-6 gap-1 rounded-lg px-1.5 text-[10px] text-muted-foreground" onClick={handleCopy} title="复制" aria-label="复制消息">
              <Copy className="h-3 w-3" />
              复制
            </Button>
            {isUser && onResend && (
              <Button size="sm" variant="ghost" className="h-6 gap-1 rounded-lg px-1.5 text-[10px] text-muted-foreground" onClick={handleResend} title="重发" aria-label="重发消息">
                <RotateCcw className="h-3 w-3" />
                重发
              </Button>
            )}
            {isUser && onEdit && !editing && (
              <Button size="sm" variant="ghost" className="h-6 gap-1 rounded-lg px-1.5 text-[10px] text-muted-foreground" onClick={startEdit} title="编辑并重发" aria-label="编辑消息">
                <Pencil className="h-3 w-3" />
                编辑
              </Button>
            )}
            {!isUser && onRegenerate && (
              <Button size="sm" variant="ghost" className="h-6 gap-1 rounded-lg px-1.5 text-[10px] text-muted-foreground" onClick={handleRegenerate} title={message.truncated ? '继续生成' : '重新生成'} aria-label={message.truncated ? '继续生成' : '重新生成'}>
                <RotateCcw className="h-3 w-3" />
                {message.truncated ? '继续' : '重新生成'}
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
    <div className="flex gap-3">
      <Avatar className="mt-5 h-8 w-8 shrink-0 shadow-sm">
        <AvatarFallback
          className={cn('rounded-xl bg-gradient-to-br text-white', info.gradient)}
        >
          <Icon className="h-3.5 w-3.5" />
        </AvatarFallback>
      </Avatar>
      <div className="space-y-1">
        <div className="px-1 text-[10px] font-medium text-muted-foreground">{agentName} 正在思考…</div>
        <div className="flex items-center gap-1 rounded-2xl rounded-tl-md border border-border/55 bg-card/85 px-4 py-3 shadow-sm">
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
    <div className="relative flex h-full items-center justify-center overflow-hidden p-4 sm:p-6">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_20%,rgba(16,185,129,0.10),transparent_34%)]" />
      <div className="relative w-full max-w-xl space-y-7 text-center">
        <div className="space-y-4">
          <div
            className={cn(
              'mx-auto flex h-16 w-16 items-center justify-center rounded-3xl bg-gradient-to-br text-white shadow-xl',
              info.gradient
            )}
            aria-hidden="true"
          >
            <Icon className="h-8 w-8" />
          </div>
          <div className="space-y-1.5">
            <h3 className="text-xl font-semibold tracking-tight">与 {agentName} 开始协作</h3>
            <p className="mx-auto max-w-md text-xs leading-relaxed text-muted-foreground">
              {info.description}
            </p>
          </div>
        </div>

        <div className="space-y-2.5">
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
            从一个任务开始
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            {suggestions.map((s, i) => (
              <button
                key={i}
                type="button"
                onClick={() => onPick(s)}
                aria-label={`使用建议提示词：${s}`}
                className="group flex items-start gap-2.5 rounded-2xl border border-border/70 bg-card/70 p-3 text-left text-xs shadow-sm backdrop-blur-sm transition-all hover:-translate-y-0.5 hover:border-emerald-500/40 hover:bg-emerald-500/5 hover:shadow-md focus-visible:ring-2 focus-visible:ring-emerald-500/40"
              >
                <Sparkles className="h-3.5 w-3.5 text-emerald-500 shrink-0" aria-hidden="true" />
                <span className="flex-1 leading-relaxed">{s}</span>
                <ArrowRight
                  className="mt-0.5 h-3 w-3 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100"
                  aria-hidden="true"
                />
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
    <div className="space-y-4 py-8">
      <div className="text-center">
        <p className="text-sm font-medium">开始一段新的对话</p>
        <p className="mt-1 text-xs text-muted-foreground">
          给 {agentName} 一个目标，或从下方选择一个起点
        </p>
      </div>
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {suggestions.map((s, i) => (
          <button
            key={i}
            type="button"
            onClick={() => onPick(s)}
            aria-label={`使用建议提示词：${s}`}
            className="group rounded-2xl border border-border/70 bg-card/60 p-4 text-left text-xs shadow-sm transition-all hover:-translate-y-0.5 hover:border-emerald-500/40 hover:bg-emerald-500/5 hover:shadow-md outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40"
          >
            <div className="mb-2 flex items-center justify-between">
              <Sparkles className="h-4 w-4 text-emerald-500" aria-hidden="true" />
              <ArrowRight className="h-3.5 w-3.5 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
            </div>
            <p className="leading-relaxed">{s}</p>
          </button>
        ))}
      </div>
    </div>
  )
}
