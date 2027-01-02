// 聊天输入区域：已上传文件展示、快捷指令栏、@ 提及选择器、Textarea、文件上传/联网/发送按钮

import type React from 'react'
import { useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { ChatExecutionSettings } from '@/components/chat/execution-settings'
import { UpgradeHintBanner } from '@/components/chat/upgrade-hint-banner'
import type { ChatExecutionPreferences } from '@/lib/chat-execution-policy'
import type { SlashCommand } from '@/lib/chat-slash-commands'
import { MAX_CHAT_MESSAGE_LENGTH } from '@/lib/chat-limits'
import {
  Search,
  Hash,
  Paperclip,
  Eraser,
  Send,
  FileText,
  X,
  Bot,
  CheckSquare,
  FileCode,
  FileImage,
  Sparkles,
  Square,
  Upload,
} from 'lucide-react'
import type { Agent, GroupConversation, MentionCandidate, UploadedFile } from './types'

export interface ChatInputProps {
  // 模式与状态
  groupMode: boolean
  sending: boolean
  // 输入值
  input: string
  onInputChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => void
  onKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void
  onClearInput: () => void
  onSend: () => void
  onStop: () => void
  // refs
  textareaRef: React.RefObject<HTMLTextAreaElement | null>
  fileInputRef: React.RefObject<HTMLInputElement | null>
  // @ 提及
  mentionQuery: string | null
  mentionCandidates: MentionCandidate[]
  mentionIndex: number
  onInsertMention: (name: string) => void
  // 文件上传（仅单聊）
  uploadedFile: UploadedFile | null
  onFileUpload: (e: React.ChangeEvent<HTMLInputElement>) => void
  onClearUploadedFile: () => void
  onDropFile?: (file: File) => void
  dragActive?: boolean
  uploadHint?: string | null
  uploading?: boolean
  // 快捷指令（仅单聊）
  onQuickCommand: (cmd: string) => void
  slashCommands: SlashCommand[]
  slashCommandIndex: number
  onSelectSlashCommand: (command: SlashCommand) => void
  // 上下文（用于 placeholder / 发送按钮 disabled 判断）
  currentAgent: Agent | null
  currentGroupConv: GroupConversation | null
  // 请求级执行策略（授权级别 + 工具轮次）
  executionPolicy: ChatExecutionPreferences
  onExecutionPolicyChange: (next: ChatExecutionPreferences) => void
}

export function ChatInput({
  groupMode,
  sending,
  input,
  onInputChange,
  onKeyDown,
  onClearInput,
  onSend,
  onStop,
  textareaRef,
  fileInputRef,
  mentionQuery,
  mentionCandidates,
  mentionIndex,
  onInsertMention,
  uploadedFile,
  onFileUpload,
  onClearUploadedFile,
  onDropFile,
  dragActive = false,
  uploadHint,
  uploading = false,
  onQuickCommand,
  slashCommands,
  slashCommandIndex,
  onSelectSlashCommand,
  currentAgent,
  currentGroupConv,
  executionPolicy,
  onExecutionPolicyChange,
}: ChatInputProps) {
  const [mobileFullscreen, setMobileFullscreen] = useState(false)
  const touchStartRef = useRef<{ x: number; y: number } | null>(null)
  const dragDepthRef = useRef(0)
  const [localDragActive, setLocalDragActive] = useState(false)
  const showDragOverlay = Boolean(onDropFile && (dragActive || localDragActive)) && !groupMode
  const isImageAttachment = Boolean(
    uploadedFile && (uploadedFile.isImage || /\.(png|jpe?g|gif|webp)$/i.test(uploadedFile.name))
  )

  // 自适应输入框高度：内容越多越高，达到上限后内部滚动。
  useEffect(() => {
    const element = textareaRef.current
    if (!element) return
    element.style.height = '0px'
    element.style.height = `${Math.min(Math.max(element.scrollHeight, 52), mobileFullscreen ? 240 : 176)}px`
  }, [input, mobileFullscreen, textareaRef])

  return (
    <footer
      className={cn(
        'shrink-0 border-t border-border/50 bg-background/72 backdrop-blur-xl transition-all',
        mobileFullscreen
          ? 'fixed inset-0 z-40 flex flex-col bg-background p-3 md:relative md:z-auto md:bg-background/72 md:p-3'
          : 'px-3 pb-3 pt-2 sm:px-4 sm:pb-4'
      )}
    >
      {mobileFullscreen && (
        <div className="mb-3 flex items-center justify-between md:hidden">
          <div>
            <span className="text-sm font-semibold">编辑消息</span>
            <p className="text-[10px] text-muted-foreground">专注输入，完成后返回对话</p>
          </div>
          <Button variant="ghost" size="sm" onClick={() => setMobileFullscreen(false)}>
            完成
          </Button>
        </div>
      )}

      <div className={cn('mx-auto flex w-full flex-1 flex-col', mobileFullscreen ? 'max-w-none' : 'max-w-4xl')}>
        {!groupMode && <UpgradeHintBanner refreshKey={sending ? 'sending' : 'idle'} />}

        {uploadHint && !groupMode && (
          <div
            role="status"
            className="mb-2 flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200"
          >
            <Upload className="h-3.5 w-3.5 shrink-0" />
            <span className="min-w-0 flex-1">{uploadHint}</span>
          </div>
        )}

        {!groupMode && uploadedFile && (
          <div className="mb-2 flex items-center gap-2 rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-3 py-2">
            {isImageAttachment && uploadedFile.previewUrl ? (
              <img
                src={uploadedFile.previewUrl}
                alt={uploadedFile.name}
                className="h-9 w-9 shrink-0 rounded-md border border-emerald-500/20 object-cover"
              />
            ) : isImageAttachment ? (
              <FileImage className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            ) : uploadedFile.name.match(/\.(js|ts|py|go|rs|java|c|cpp|html|css|json|yaml|yml|md)$/i) ? (
              <FileCode className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <FileText className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            )}
            <span className="min-w-0 flex-1 truncate text-xs" title={uploadedFile.name}>
              {uploadedFile.name}
            </span>
            <span className="shrink-0 text-[10px] text-muted-foreground">
              {(uploadedFile.size / 1024).toFixed(1)}KB
            </span>
            <button
              type="button"
              onClick={onClearUploadedFile}
              className="rounded p-0.5 text-muted-foreground outline-none hover:text-rose-500 focus-visible:ring-2 focus-visible:ring-rose-500/40"
              aria-label={`移除已上传文件 ${uploadedFile.name}`}
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        )}

        {!groupMode && (
          <div
            className="mb-2 flex items-center gap-1.5 overflow-x-auto scrollbar-thin"
            role="toolbar"
            aria-label="快捷指令"
          >
            <span className="mr-0.5 inline-flex shrink-0 items-center gap-1 text-[10px] font-medium text-muted-foreground">
              <Sparkles className="h-3 w-3 text-emerald-500" />
              快捷
            </span>
            {[
              { cmd: 'search', label: '搜索', icon: Search },
              { cmd: 'summarize', label: '总结', icon: Hash },
              { cmd: 'translate', label: '翻译', icon: Hash },
              { cmd: 'code', label: '代码', icon: Hash },
              { cmd: 'analyze', label: '分析', icon: Hash },
              { cmd: 'brainstorm', label: '头脑风暴', icon: Hash },
              { cmd: 'task', label: '建任务', icon: CheckSquare },
            ].map(({ cmd, label, icon: Icon }) => (
              <button
                key={cmd}
                type="button"
                onClick={() => onQuickCommand(cmd)}
                disabled={sending}
                aria-label={`快捷指令 ${label}`}
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border/70 bg-background/60 px-2.5 py-1 text-[10px] text-muted-foreground outline-none transition-colors hover:border-emerald-500/30 hover:bg-emerald-500/10 hover:text-emerald-600 focus-visible:ring-2 focus-visible:ring-emerald-500/40 disabled:opacity-50 dark:hover:text-emerald-400"
              >
                <Icon className="h-2.5 w-2.5" />
                {label}
              </button>
            ))}
          </div>
        )}

        <div className="relative">
          {showDragOverlay && (
            <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center rounded-2xl border-2 border-dashed border-emerald-500/70 bg-emerald-500/10 backdrop-blur-[1px]">
              <div className="flex flex-col items-center gap-1 rounded-xl bg-background/90 px-4 py-3 text-center shadow-sm">
                <Upload className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                <span className="text-xs font-medium">松手添加附件</span>
                <span className="text-[10px] text-muted-foreground">支持文档、代码与图片（最大 5MB）</span>
              </div>
            </div>
          )}
          {slashCommands.length > 0 && (
            <div
              id="chat-slash-command-menu"
              role="listbox"
              aria-label="斜杠指令"
              className="absolute bottom-full left-0 right-0 z-30 mb-2 max-h-72 overflow-y-auto rounded-2xl border border-border bg-popover py-1 shadow-xl scrollbar-thin"
            >
              <div className="flex items-center justify-between border-b border-border bg-muted/30 px-3 py-1.5 text-[10px] text-muted-foreground">
                <span>斜杠指令 · ↑↓ 选择 · Enter 确认 · Esc 关闭</span>
                <span>{slashCommands.length} 项</span>
              </div>
              {slashCommands.map((command, index) => (
                <button
                  key={command.id}
                  type="button"
                  role="option"
                  aria-selected={index === slashCommandIndex}
                  onMouseDown={(event) => {
                    event.preventDefault()
                    onSelectSlashCommand(command)
                  }}
                  className={cn(
                    'flex w-full items-center gap-2.5 px-3 py-2 text-left transition-colors',
                    index === slashCommandIndex ? 'bg-emerald-500/10' : 'hover:bg-muted/60'
                  )}
                >
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-500/15 to-cyan-500/10 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                    /
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="font-mono text-xs font-medium">{command.command}</span>
                      <span className="text-[10px] text-muted-foreground">{command.label}</span>
                    </span>
                    <span className="mt-0.5 block truncate text-[10px] text-muted-foreground">
                      {command.description}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}
          {mentionQuery !== null && mentionCandidates.length > 0 && (
            <div className="absolute bottom-full left-0 right-0 z-20 mb-2 max-h-60 overflow-y-auto rounded-2xl border border-border bg-popover py-1 shadow-xl scrollbar-thin">
              <div className="border-b border-border bg-muted/30 px-3 py-1.5 text-[10px] text-muted-foreground">
                {groupMode
                  ? '@ 提及群聊智能体 · ↑↓ 选择 · Enter 确认 · Esc 取消'
                  : '@ 提及工作流或智能体 · ↑↓ 选择 · Enter 确认 · Esc 取消'}
              </div>
              {mentionCandidates.map((candidate, index) => (
                <button
                  key={candidate.id + index}
                  type="button"
                  onMouseDown={(event) => {
                    event.preventDefault()
                    onInsertMention(candidate.name)
                  }}
                  onClick={(event) => {
                    event.preventDefault()
                    onInsertMention(candidate.name)
                  }}
                  className={cn(
                    'flex w-full items-center gap-2 px-3 py-2 text-left transition-colors',
                    index === mentionIndex ? 'bg-emerald-500/10' : 'hover:bg-muted/60'
                  )}
                >
                  <div
                    className={cn(
                      'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[10px] font-bold',
                      candidate.kind === 'workflow'
                        ? 'bg-violet-500/10 text-violet-600 dark:text-violet-400'
                        : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                    )}
                  >
                    {candidate.kind === 'workflow' ? 'WF' : <Bot className="h-3 w-3" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-xs font-medium">{candidate.name}</span>
                      <span
                        className={cn(
                          'shrink-0 rounded px-1 text-[9px]',
                          candidate.kind === 'workflow'
                            ? 'bg-violet-500/10 text-violet-600 dark:text-violet-400'
                            : 'bg-muted text-muted-foreground'
                        )}
                      >
                        {candidate.kind === 'workflow' ? '工作流' : '智能体'}
                      </span>
                    </div>
                    <div className="truncate text-[10px] text-muted-foreground">
                      {candidate.kind === 'workflow'
                        ? `${candidate.nodeCount} 节点 · ${candidate.description || '多智能体协作'}`
                        : candidate.description}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}

          <div
            className={cn(
              'relative flex flex-col rounded-2xl border border-border/80 bg-card shadow-[0_12px_40px_-24px_rgba(15,23,42,0.5)] transition-all',
              'focus-within:border-emerald-500/40 focus-within:shadow-[0_14px_44px_-22px_rgba(16,185,129,0.35)]',
              mobileFullscreen && 'flex-1'
            )}
            onDragEnter={onDropFile && !groupMode ? (event) => {
              if (!event.dataTransfer.types.includes('Files')) return
              event.preventDefault()
              dragDepthRef.current += 1
              setLocalDragActive(true)
            } : undefined}
            onDragOver={onDropFile && !groupMode ? (event) => {
              if (!event.dataTransfer.types.includes('Files')) return
              event.preventDefault()
              event.dataTransfer.dropEffect = 'copy'
            } : undefined}
            onDragLeave={onDropFile && !groupMode ? (event) => {
              if (!event.dataTransfer.types.includes('Files')) return
              event.preventDefault()
              dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
              if (dragDepthRef.current === 0) setLocalDragActive(false)
            } : undefined}
            onDrop={onDropFile && !groupMode ? (event) => {
              const file = event.dataTransfer.files?.[0]
              if (!file) return
              event.preventDefault()
              dragDepthRef.current = 0
              setLocalDragActive(false)
              onDropFile(file)
            } : undefined}
          >
            <Textarea
              ref={textareaRef}
              value={input}
              onChange={onInputChange}
              onKeyDown={onKeyDown}
              onPaste={onDropFile && !groupMode ? (event) => {
                const items = event.clipboardData?.items
                if (!items) return
                for (const item of Array.from(items)) {
                  if (item.kind !== 'file') continue
                  const pasted = item.getAsFile()
                  if (!pasted) continue
                  event.preventDefault()
                  onDropFile(pasted)
                  return
                }
              } : undefined}
              onTouchStart={(event) => {
                const touch = event.touches[0]
                touchStartRef.current = touch ? { x: touch.clientX, y: touch.clientY } : null
              }}
              onTouchEnd={(event) => {
                const start = touchStartRef.current
                touchStartRef.current = null
                const touch = event.changedTouches[0]
                if (!start || !touch) return
                const dx = Math.abs(touch.clientX - start.x)
                const dy = Math.abs(touch.clientY - start.y)
                if (dx < 16 && dy < 16) return
                const element = event.currentTarget
                const nearBottom =
                  element.scrollHeight - element.scrollTop - element.clientHeight < 24
                const editingExistingText = input.trim().length > 0
                if (!editingExistingText && dy > 28 && Math.abs(dy) >= dx && nearBottom) {
                  setMobileFullscreen(true)
                }
              }}
              onFocus={() => {
                if (window.innerWidth < 768) setMobileFullscreen(true)
              }}
              placeholder={
                groupMode
                  ? `向「${currentGroupConv?.title ?? '群聊'}」发送消息，@智能体名 指定回复者…`
                  : `给 ${currentAgent?.name ?? '助手'} 一个新任务… 输入 @ 提及工作流`
              }
              rows={1}
              aria-label="消息输入框"
              className={cn(
                'min-h-[52px] resize-none border-0 bg-transparent px-4 pb-1 pt-3 text-sm shadow-none focus-visible:ring-0',
                mobileFullscreen ? 'max-h-none flex-1' : 'max-h-44'
              )}
              aria-expanded={slashCommands.length > 0}
              aria-controls={slashCommands.length > 0 ? 'chat-slash-command-menu' : undefined}
            />

            <div className="flex items-center gap-0.5 px-2 pb-1.5">
              {!groupMode && (
                <>
                  <input
                    type="file"
                    ref={fileInputRef}
                    className="hidden"
                    onChange={onFileUpload}
                    accept=".txt,.md,.json,.csv,.tsv,.xml,.yaml,.yml,.js,.ts,.py,.go,.rs,.java,.c,.cpp,.h,.sh,.sql,.html,.css,image/*,.pdf"
                  />
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7 rounded-lg text-muted-foreground"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={sending}
                    aria-label="上传文件"
                    title="上传文件"
                  >
                    {uploading ? (
                      <span className="h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent" />
                    ) : (
                      <Paperclip className="h-3.5 w-3.5" />
                    )}
                  </Button>
                </>
              )}
              {!groupMode && (
                <ChatExecutionSettings
                  value={executionPolicy}
                  onChange={onExecutionPolicyChange}
                />
              )}

              <span
                className={cn(
                  'ml-auto text-[10px] tabular-nums',
                  input.length > MAX_CHAT_MESSAGE_LENGTH
                    ? 'text-rose-500'
                    : 'text-muted-foreground'
                )}
                title={input.length > MAX_CHAT_MESSAGE_LENGTH ? '消息超出长度上限，请拆分后发送' : undefined}
              >
                {input.length > 0
                  ? `${input.length} / ${MAX_CHAT_MESSAGE_LENGTH} 字`
                  : 'Enter 发送'}
              </span>
              {input && (
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-7 w-7 rounded-lg text-muted-foreground"
                  onClick={onClearInput}
                  disabled={sending}
                  aria-label="清空输入"
                >
                  <Eraser className="h-3.5 w-3.5" />
                </Button>
              )}
              {sending ? (
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={onStop}
                  aria-label="停止生成"
                  title="停止生成"
                  className="h-8 rounded-xl px-2.5"
                >
                  <Square className="mr-1 h-3 w-3 fill-current" />
                  停止
                </Button>
              ) : (
                <Button
                  size="icon"
                  onClick={onSend}
                  disabled={!input.trim() || (groupMode && !currentGroupConv)}
                  aria-label="发送消息"
                  title="发送消息"
                  className={cn(
                    'h-8 w-8 rounded-xl text-white shadow-sm transition-transform active:scale-95',
                    groupMode
                      ? 'bg-gradient-to-br from-violet-500 to-purple-600 hover:from-violet-600 hover:to-purple-700'
                      : 'bg-gradient-to-br from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700'
                  )}
                >
                  <Send className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          </div>
        </div>

        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 px-1 text-[10px] text-muted-foreground">
          <span className="flex min-w-0 items-center gap-2">
            <span className="shrink-0">Enter 发送 · Shift+Enter 换行 · 可粘贴或拖入附件</span>
            {groupMode ? (
              <span className="hidden shrink-0 text-violet-600 dark:text-violet-400 sm:inline">
                · 群聊按 @ 指定回复
              </span>
            ) : (
              <span className="hidden shrink-0 text-emerald-600 dark:text-emerald-400 sm:inline">
                · @工作流 · /指令
              </span>
            )}
          </span>
          <span className="shrink-0 text-muted-foreground/70">
            {currentAgent?.type === 'personal' ? 'Personal Agent 已接入上下文' : '任务与工具在后台持续执行'}
          </span>
        </div>
      </div>
    </footer>
  )
}
