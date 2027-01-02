'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { getAgentTypeInfo } from '@/lib/agents'
import { findMessageMatches, messageDomId, nextSearchMatchIndex } from '@/lib/message-search'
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
import { ArrowDown, Bot, ChevronDown, ChevronUp, Search, Users, X } from 'lucide-react'
import type { Agent, Conversation, Message, GroupConversation, GroupMessage } from '@/components/chat/types'

export interface MessageListProps {
  searchOpen?: boolean
  onToggleSearch?: () => void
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
  searchOpen = false,
  onToggleSearch,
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
  const [searchQuery, setSearchQuery] = useState('')
  const [matchIndex, setMatchIndex] = useState(-1)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const suppressAutoScrollRef = useRef(false)
  const activeKey = groupMode ? currentGroupConv?.id : currentConv?.id
  const previousActiveKeyRef = useRef(activeKey)
  const [localSearchOpen, setLocalSearchOpen] = useState(false)
  const isSearchOpen = onToggleSearch ? searchOpen : localSearchOpen
  const setSearchOpen = useCallback((next: boolean | ((open: boolean) => boolean)) => {
    if (onToggleSearch) {
      if (typeof next === 'boolean' && next !== searchOpen) onToggleSearch()
      return
    }
    setLocalSearchOpen(next)
  }, [onToggleSearch, searchOpen])

  const activeMessages = useMemo<Array<Message | GroupMessage>>(
    () => (groupMode ? groupMessages : messages),
    [groupMode, groupMessages, messages],
  )
  const matches = useMemo(
    () => (isSearchOpen ? findMessageMatches(activeMessages, searchQuery) : []),
    [isSearchOpen, activeMessages, searchQuery],
  )
  const activeMatch = matchIndex >= 0 && matchIndex < matches.length ? matches[matchIndex] : null
  const effectiveMatchIndex = activeMatch ? matchIndex : -1
  const effectiveSnippet = activeMatch?.snippet ?? ''

  const jumpToMatch = useCallback((index: number) => {
    const match = matches[index]
    if (!match) return
    setMatchIndex(index)
    suppressAutoScrollRef.current = true
    stickToBottomRef.current = false
    const element = document.getElementById(messageDomId(match.id))
    element?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [matches])

  const closeSearch = useCallback(() => {
    setSearchOpen(false)
    setSearchQuery('')
    setMatchIndex(-1)
    suppressAutoScrollRef.current = false
    if (onToggleSearch) {
      if (searchOpen) onToggleSearch()
    } else {
      setLocalSearchOpen(false)
    }
  }, [onToggleSearch, searchOpen, setSearchOpen])

  useEffect(() => {
    if (!isSearchOpen) return
    searchInputRef.current?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        closeSearch()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isSearchOpen, closeSearch])

  useEffect(() => {
    if (onToggleSearch) return
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault()
        setSearchOpen(true)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onToggleSearch, setSearchOpen])

  if (previousActiveKeyRef.current !== activeKey) {
    previousActiveKeyRef.current = activeKey
    if (matchIndex !== -1) setMatchIndex(-1)
  }

  const handleSearchQueryChange = (nextQuery: string) => {
    setSearchQuery(nextQuery)
    const nextMatches = isSearchOpen
      ? findMessageMatches(activeMessages, nextQuery)
      : []
    setMatchIndex(nextMatches.length > 0 ? 0 : -1)
    const first = nextMatches[0]
    if (first) {
      suppressAutoScrollRef.current = true
      stickToBottomRef.current = false
      requestAnimationFrame(() => {
        document.getElementById(messageDomId(first.id))?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      })
    }
  }

  const scrollToBottom = (behavior: ScrollBehavior = 'auto') => {
    const element = scrollRef.current
    if (!element) return
    stickToBottomRef.current = true
    setShowJump(false)
    element.scrollTo({ top: element.scrollHeight, behavior })
  }

  useEffect(() => {
    stickToBottomRef.current = true
    setShowJump(false)
    requestAnimationFrame(() => scrollToBottom('auto'))
  }, [activeKey])

  useEffect(() => {
    const latest = groupMode ? groupMessages.at(-1) : messages.at(-1)
    const userJustSent = latest?.role === 'user'
    if (suppressAutoScrollRef.current) {
      suppressAutoScrollRef.current = false
      return
    }
    if ((stickToBottomRef.current || userJustSent) && !isSearchOpen) {
      requestAnimationFrame(() => scrollToBottom(sending ? 'auto' : 'smooth'))
    } else if (latest) {
      setShowJump(true)
    }
  }, [messages, groupMessages, sending, groupMode, isSearchOpen, activeKey])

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
      {isSearchOpen && (
        <div
          role="search"
          aria-label="搜索当前对话消息"
          className="absolute right-4 top-3 z-20 flex w-[min(420px,calc(100%-2rem))] items-center gap-1.5 rounded-xl border border-border/80 bg-background/95 px-2 py-1.5 shadow-lg backdrop-blur-xl sm:right-6"
        >
          <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <input
            ref={searchInputRef}
            value={searchQuery}
            onChange={(event) => handleSearchQueryChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                const delta = event.shiftKey ? -1 : 1
                jumpToMatch(nextSearchMatchIndex(effectiveMatchIndex, delta, matches.length))
              }
            }}
            placeholder="查找消息…"
            aria-label="查找消息"
            className="h-7 min-w-0 flex-1 bg-transparent px-1 text-xs outline-none placeholder:text-muted-foreground"
          />
          <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground" aria-live="polite">
            {searchQuery.trim() ? (matches.length > 0 ? `${effectiveMatchIndex + 1}/${matches.length}` : '无结果') : 'Ctrl+F'}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={matches.length === 0}
            onClick={() => jumpToMatch(nextSearchMatchIndex(effectiveMatchIndex, -1, matches.length))}
            aria-label="上一条匹配"
            className="h-6 w-6 rounded-lg"
          >
            <ChevronUp className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={matches.length === 0}
            onClick={() => jumpToMatch(nextSearchMatchIndex(effectiveMatchIndex, 1, matches.length))}
            aria-label="下一条匹配"
            className="h-6 w-6 rounded-lg"
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={closeSearch}
            aria-label="关闭搜索"
            className="h-6 w-6 rounded-lg"
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      )}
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
        {effectiveSnippet ? `当前匹配：${effectiveSnippet}` : ''}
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
              <div key={msg.id} id={messageDomId(msg.id)}>
                <GroupMessageBubble
                  message={msg}
                  agentType={getAgentTypeById(msg.agentId)}
                />
              </div>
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
            <div key={msg.id} id={messageDomId(msg.id)} data-search-active={activeMatch?.id === msg.id ? 'true' : undefined}>
              <MessageBubble
                message={msg}
                agentName={currentAgent.name}
                agentType={currentAgent.type}
                agentId={currentAgent.id}
                onResend={msg.role === 'user' ? onResendMessage : undefined}
                onRegenerate={msg.role === 'assistant' ? onRegenerateMessage : undefined}
                onEdit={msg.role === 'user' ? onEditMessage : undefined}
                onHITLDecision={onHITLDecision}
              />
            </div>
          ))
        )}
        {sending && !messages.some((m) => m.isStreaming) && (
          <TypingIndicator agentName={currentAgent.name} agentType={currentAgent.type} />
        )}
      </div>
  )
}
