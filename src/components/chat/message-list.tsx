'use client'

import { cn } from '@/lib/utils'
import { getAgentTypeInfo } from '@/lib/agents'
import { ScrollArea } from '@/components/ui/scroll-area'
import { LoadingState, ErrorState } from '@/components/ui/feedback'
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
import { Bot, Users } from 'lucide-react'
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
  messagesEndRef: React.RefObject<HTMLDivElement | null>
  onNewConversation: () => Promise<string | undefined>
  onSend: (text: string, convId?: string) => void
  onLoadConversation: (id: string) => void
  onLoadGroupConversation: (id: string) => void
  onCreateGroup: () => void
  onResendMessage: (msg: Message) => void
  onRegenerateMessage?: (msg: Message) => void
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
  messagesEndRef,
  onNewConversation,
  onSend,
  onLoadConversation,
  onLoadGroupConversation,
  onCreateGroup,
  onResendMessage,
  onRegenerateMessage,
  onHITLDecision,
  getAgentTypeById,
}: MessageListProps) {
  if (!currentAgent) return null

  const agentInfo = getAgentTypeInfo(currentAgent.type)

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
    return (
      <ScrollArea className="h-full">
        <div className="space-y-4 p-4 pb-6">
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
          <div ref={messagesEndRef} />
        </div>
      </ScrollArea>
    )
  }

  if (!currentConv) {
    return (
      <EmptyChat
        agentName={currentAgent.name}
        agentType={currentAgent.type}
        onPick={async (text) => {
          const convId = await onNewConversation()
          if (convId) {
            onSend(text, convId)
          }
        }}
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

  return (
    <ScrollArea className="h-full">
      <div className="space-y-4 p-4 pb-6">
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
              onResend={msg.role === 'user' ? onResendMessage : undefined}
              onRegenerate={msg.role === 'assistant' ? onRegenerateMessage : undefined}
              onHITLDecision={onHITLDecision}
            />
          ))
        )}
        {sending && !messages.some((m) => m.isStreaming) && (
          <TypingIndicator agentName={currentAgent.name} agentType={currentAgent.type} />
        )}
        <div ref={messagesEndRef} />
      </div>
    </ScrollArea>
  )
}
