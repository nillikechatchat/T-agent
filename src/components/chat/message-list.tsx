'use client'

import { useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { getAgentTypeInfo } from '@/lib/agents'
import { LoadingState, ErrorState } from '@/components/ui/feedback'
import { Button } from '@/components/ui/button'
import {
  GroupMessageBubble,
  GroupTypingIndicator,
  EmptyGroupChat,
} from '@/components/chat/group-chat-parts'
import {
  MessageBubble,
  TypingIndicator,
  EmptyChat,
  EmptyMessages,
} from '@/components/chat/message-parts'
import { TYPE_ICON_MAP } from '@/components/chat/constants'
import { ArrowDown, Bot, Users } from 'lucide-react'
import type { Agent, Conversation, Message, GroupConversation, GroupMessage } from '@/components/chat/types'

export interface MessageListProps {
  groupMode: boolean
  currentAgent: Agent | null
  currentConv: Conversation | null
  currentGroupConv: GroupConversation | null
  messages: Message[]
  groupMessages: GroupMessage[]
  sending: boolean
  loadingMsgs: boolean
  loadingGroupMsgs: boolean
  loadError: string | null
  loadGroupError: string | null
  groupConversations: GroupConversation[]
  onSend: (text: string, convId?: string) => void
  onLoadConversation: (id: string) => void
  onLoadGroupConversation: (id: string) => void
  onCreateGroup: () => void
  onResendMessage: (msg: Message) => void
  onRegenerateMessage?: (msg: Message) => void
  onEditMessage?: (msg: Message, nextContent: string) => void
  onHITLDecision: (snapshotId: string, decision: 'approved' | 'rejected') => Promise<void>
  getAgentTypeById: (id: string) => string
}

export function MessageList({
  groupMode,
  currentAgent,
  currentConv,
  currentGroupConv,
  messages,
  groupMessages,
  sending,
  loadingMsgs,
  loadingGroupMsgs,
  loadError,
  loadGroupError,
  groupConversations,
  onSend,
  onLoadConversation,
  onLoadGroupConversation,
  onCreateGroup,
  onResendMessage,
  onRegenerateMessage,
  onEditMessage,
  onHITLDecision,
  getAgentTypeById,
}: MessageListProps) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const stickToBottomRef = useRef(true)
  const [showJump, setShowJump] = useState(false)

  const scrollToBottom = (behavior: ScrollBehavior = 'auto') => {
    const element = scrollRef.current
    if (!element) return
    stickToBottomRef.current = true
    setShowJump(false)
    element.scrollTo({ top: element.scrollHeight, behavior })
  }

  const activeKey = groupMode ? currentGroupConv?.id : currentConv?.id
  useEffect(() => {
    stickToBottomRef.current = true
    setShowJump(false)
    requestAnimationFrame(() => scrollToBottom('auto'))
  }, [activeKey])

  useEffect(() => {
    const latest = groupMode ? groupMessages.at(-1) : messages.at(-1)
    const userJustSent = latest?.role === 'user'
    if (stickToBottomRef.current || userJustSent) {
      requestAnimationFrame(() => scrollToBottom(sending ? 'auto' : 'smooth'))
    } else if (latest) {
      setShowJump(true)
    }
  }, [messages, groupMessages, sending, groupMode])

  const handleScroll = () => {
    const element = scrollRef.current
    if (!element) return
    const distance = element.scrollHeight - element.scrollTop - element.clientHeight
    const atBottom = distance < 120
    stickToBottomRef.current = atBottom
    if (atBottom) setShowJump(false)
  }

  const scrollContainer = (children: React.ReactNode) => (
    <div className="relative h-full" role="log" aria-live="polite" aria-relevant="additions text" aria-label="对话消息">
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="h-full overflow-y-auto overscroll-contain scroll-smooth"
      >
        {children}
      </div>
      {showJump && (
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => scrollToBottom('smooth')}
          aria-label="回到底部最新消息"
          className="absolute bottom-4 left-1/2 z-10 h-8 -translate-x-1/2 rounded-full border border-border/70 px-3 text-[11px] shadow-lg"
        >
          <ArrowDown className="mr-1 h-3.5 w-3.5" />
          回到底部
        </Button>
      )}
      <span className="sr-only" role="status" aria-live="polite">
        {sending ? '正在生成回复' : ''}
      </span>
    </div>
  )

  if (!currentAgent) return null

  if (groupMode) {
    if (!currentGroupConv) {
      return (
        <EmptyGroupChat
          hasConversations={groupConversations.length > 0}
          onCreate={onCreateGroup}
        />
      )
    }
    if (loadingGroupMsgs) {
      return <LoadingState rows={4} title="加载群聊消息…" />
    }
    if (loadGroupError) {
      return (
        <ErrorState
          title="加载群聊消息失败"
          description={loadGroupError}
          onRetry={() => currentGroupConv && onLoadGroupConversation(currentGroupConv.id)}
        />
      )
    }
    return scrollContainer(
        <div className="mx-auto w-full max-w-4xl space-y-5 px-4 pb-10 pt-6 sm:px-6">
          {groupMessages.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <Users className="h-12 w-12 text-violet-500/30 mb-3" />
              <p className="text-sm font-medium">开始群聊对话</p>
              <p className="text-xs text-muted-foreground mt-1 max-w-sm">
                发送消息并使用 @智能体名 指定回复者，被 @ 的智能体会回复你。未被 @ 的智能体不会响应。
              </p>
              <div className="mt-3 flex flex-wrap gap-1.5 justify-center max-w-md">
                {currentGroupConv.agents.slice(0, 6).map((a) => {
                  const info = getAgentTypeInfo(a.type)
                  const Icon = TYPE_ICON_MAP[info.icon] ?? Bot
                  return (
                    <span key={a.id} className="inline-flex items-center gap-1 rounded-full border border-border bg-card/40 px-2 py-0.5 text-[10px]">
                      <span className={cn('flex h-3 w-3 items-center justify-center rounded-full bg-gradient-to-br text-white', info.gradient)}>
                        <Icon className="h-2 w-2" />
                      </span>
                      {a.name}
                    </span>
                  )
                })}
              </div>
            </div>
          ) : (
            groupMessages.map((msg) => (
              <GroupMessageBubble
                key={msg.id}
                message={msg}
                agentType={getAgentTypeById(msg.agentId)}
              />
            ))
          )}
          {sending && !groupMessages.some((m) => m.isStreaming) && (
            <GroupTypingIndicator agents={currentGroupConv.agents} />
          )}
        </div>
    )
  }

  if (!currentConv) {
    return (
      <EmptyChat
        agentName={currentAgent.name}
        agentType={currentAgent.type}
        onPick={(text) => onSend(text)}
      />
    )
  }

  if (loadingMsgs) {
    return <LoadingState rows={3} title="加载消息…" />
  }

  if (loadError) {
    return (
      <ErrorState
        title="加载消息失败"
        description={loadError}
        onRetry={() => currentConv && onLoadConversation(currentConv.id)}
      />
    )
  }

  return scrollContainer(
      <div className="mx-auto w-full max-w-4xl space-y-5 px-4 pb-10 pt-6 sm:px-6">
        {messages.length === 0 ? (
          <EmptyMessages
            agentName={currentAgent.name}
            agentType={currentAgent.type}
            onPick={(text) => onSend(text)}
          />
        ) : (
          messages.map((msg) => (
            <MessageBubble
              key={msg.id}
              message={msg}
              agentName={currentAgent.name}
              agentType={currentAgent.type}
              agentId={currentAgent.id}
              onResend={msg.role === 'user' ? onResendMessage : undefined}
              onRegenerate={msg.role === 'assistant' ? onRegenerateMessage : undefined}
              onEdit={msg.role === 'user' ? onEditMessage : undefined}
              onHITLDecision={onHITLDecision}
            />
          ))
        )}
        {sending && !messages.some((m) => m.isStreaming) && (
          <TypingIndicator agentName={currentAgent.name} agentType={currentAgent.type} />
        )}
      </div>
  )
}
