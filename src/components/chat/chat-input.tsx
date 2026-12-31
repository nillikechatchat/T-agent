// 聊天输入区域：已上传文件展示、快捷指令栏、@ 提及选择器、Textarea、文件上传/联网/发送按钮

import type React from 'react'
import { useState, useCallback } from 'react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { ChatExecutionSettings } from '@/components/chat/execution-settings'
import type { ChatExecutionPreferences } from '@/lib/chat-execution-policy'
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
  Square,
  FileCode,
  FileImage,
  File,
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
  // 快捷指令（仅单聊）
  onQuickCommand: (cmd: string) => void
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
  onQuickCommand,
  currentAgent,
  currentGroupConv,
  executionPolicy,
  onExecutionPolicyChange,
}: ChatInputProps) {
  const [mobileFullscreen, setMobileFullscreen] = useState(false)

  return (
    <footer className={cn(
      'border-t border-border bg-card/60 transition-all',
      mobileFullscreen ? 'fixed inset-0 z-40 flex flex-col p-4 md:relative md:p-3' : 'p-3'
    )}>
      {/* 移动端全屏模式关闭按钮 */}
      {mobileFullscreen && (
        <div className="flex items-center justify-between mb-3 md:hidden">
          <span className="text-sm font-medium">编辑消息</span>
          <Button variant="ghost" size="sm" onClick={() => setMobileFullscreen(false)}>
            完成
          </Button>
        </div>
      )}
      {/* 已上传文件展示（仅单聊） */}
      {!groupMode && uploadedFile && (
        <div className="mb-2 flex items-center gap-2 rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-2.5 py-1.5">
          {uploadedFile.name.match(/\.(jpg|jpeg|png|gif|webp|svg)$/i) ? (
            <FileImage className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          ) : uploadedFile.name.match(/\.(js|ts|py|go|rs|java|c|cpp|html|css|json|yaml|yml|md)$/i) ? (
            <FileCode className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          ) : (
            <FileText className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          )}
          <span className="text-xs truncate flex-1">{uploadedFile.name}</span>
          <span className="text-[10px] text-muted-foreground shrink-0">{(uploadedFile.size / 1024).toFixed(1)}KB</span>
          <button
            onClick={onClearUploadedFile}
            className="text-muted-foreground hover:text-rose-500 rounded p-0.5 outline-none focus-visible:ring-2 focus-visible:ring-rose-500/40"
            aria-label={`移除已上传文件 ${uploadedFile.name}`}
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}
      {/* 快捷指令栏（仅单聊） */}
      {!groupMode && (
        <div
          className="mb-1.5 flex items-center gap-1 overflow-x-auto sm:flex-wrap sm:overflow-visible scrollbar-thin"
          role="toolbar"
          aria-label="快捷指令"
        >
          {[
            { cmd: 'search', label: '/搜索', icon: Search },
            { cmd: 'summarize', label: '/总结', icon: Hash },
            { cmd: 'translate', label: '/翻译', icon: Hash },
            { cmd: 'code', label: '/代码', icon: Hash },
            { cmd: 'analyze', label: '/分析', icon: Hash },
            { cmd: 'brainstorm', label: '/头脑风暴', icon: Hash },
            { cmd: 'task', label: '/建任务', icon: CheckSquare },
          ].map(({ cmd, label, icon: Icon }) => (
            <button
              key={cmd}
              type="button"
              onClick={() => onQuickCommand(cmd)}
              disabled={sending}
              aria-label={`快捷指令 ${label}`}
              className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border bg-muted/30 px-2 py-0.5 text-[10px] text-muted-foreground hover:bg-emerald-500/10 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors disabled:opacity-50 outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40"
            >
              <Icon className="h-2.5 w-2.5" />
              {label}
            </button>
          ))}
        </div>
      )}
      <div className="relative">
        {/* @ 提及选择器（单聊：工作流+智能体；群聊：仅群聊成员智能体） */}
        {mentionQuery !== null && mentionCandidates.length > 0 && (
          <div className="absolute bottom-full left-0 right-0 mb-1 rounded-lg border border-border bg-popover shadow-lg overflow-hidden z-20 max-h-60 overflow-y-auto scrollbar-thin">
            <div className="px-2 py-1 text-[10px] text-muted-foreground border-b border-border bg-muted/30">
              {groupMode
                ? '@ 提及群聊智能体（仅被 @ 的智能体回复 · ↑↓ 选择 · Enter 确认 · Esc 取消）'
                : '@ 提及工作流或智能体（↑↓ 选择 · Enter 确认 · Esc 取消）'}
            </div>
            {mentionCandidates.map((c, i) => (
              <button
                key={c.id + i}
                type="button"
                onMouseDown={(e) => { e.preventDefault(); onInsertMention(c.name) }}
                onClick={(e) => { e.preventDefault(); onInsertMention(c.name) }}
                className={cn(
                  'flex w-full items-center gap-2 px-2.5 py-1.5 text-left transition-colors',
                  i === mentionIndex ? 'bg-emerald-500/10' : 'hover:bg-muted/60'
                )}
              >
                <div className={cn(
                  'flex h-6 w-6 shrink-0 items-center justify-center rounded text-[10px] font-bold',
                  c.kind === 'workflow' ? 'bg-violet-500/10 text-violet-600 dark:text-violet-400' : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                )}>
                  {c.kind === 'workflow' ? 'WF' : <Bot className="h-3 w-3" />}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-medium truncate">{c.name}</span>
                    <span className={cn(
                      'text-[9px] px-1 rounded shrink-0',
                      c.kind === 'workflow' ? 'bg-violet-500/10 text-violet-600 dark:text-violet-400' : 'bg-muted text-muted-foreground'
                    )}>
                      {c.kind === 'workflow' ? '工作流' : '智能体'}
                    </span>
                  </div>
                  <div className="text-[10px] text-muted-foreground truncate">
                    {c.kind === 'workflow' ? `${c.nodeCount} 节点 · ${c.description || '多智能体协作'}` : c.description}
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
        <Textarea
          ref={textareaRef}
          value={input}
          onChange={onInputChange}
          onKeyDown={onKeyDown}
          onFocus={() => { if (window.innerWidth < 768) setMobileFullscreen(true) }}
          placeholder={groupMode
            ? `向「${currentGroupConv?.title ?? '群聊'}」发送消息…  必须 @智能体名 指定回复者（未被@不响应）  (Enter 发送)`
            : `向 ${currentAgent?.name ?? '助手'} 发送消息…  @提及工作流  /快捷指令  (Enter 发送)`
          }
          rows={2}
          disabled={sending}
          aria-label="消息输入框"
          className="min-h-[56px] max-h-32 resize-none pr-20 sm:pr-28 text-sm"
        />
        <div className="absolute right-2 bottom-2 flex items-center gap-1">
          {/* 文件上传（仅单聊） */}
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
                size="sm"
                variant="ghost"
                className="h-7 w-7 p-0 text-muted-foreground focus-visible:ring-2 focus-visible:ring-emerald-500/40"
                onClick={() => fileInputRef.current?.click()}
                disabled={sending}
                aria-label="上传文件"
                title="上传文件"
              >
                <Paperclip className="h-3.5 w-3.5" />
              </Button>
            </>
          )}
          {input && (
            <Button
              size="sm"
              variant="ghost"
              className="h-7 w-7 p-0 text-muted-foreground focus-visible:ring-2 focus-visible:ring-emerald-500/40"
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
              className="h-7 focus-visible:ring-2 focus-visible:ring-destructive/40"
            >
              <Square className="h-3.5 w-3.5 mr-1" />
              停止
            </Button>
          ) : (
            <Button
              size="sm"
              onClick={onSend}
              disabled={!input.trim() || (groupMode && !currentGroupConv)}
              aria-label="发送消息"
              className={cn(
                'h-7 text-white focus-visible:ring-2 focus-visible:ring-emerald-500/40',
                groupMode
                  ? 'bg-gradient-to-br from-violet-500 to-purple-600 hover:from-violet-600 hover:to-purple-700'
                  : 'bg-gradient-to-br from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700'
              )}
            >
              <Send className="h-3.5 w-3.5 mr-1" />
              发送
            </Button>
          )}
        </div>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[10px] text-muted-foreground">
        <span className="flex items-center gap-2 min-w-0">
          <span className="shrink-0">Enter 发送 · Shift+Enter 换行</span>
          {groupMode ? (
            <span className="text-violet-600 dark:text-violet-400 shrink-0 hidden sm:inline">· 群聊模式：智能体依次回复</span>
          ) : (
            <>
              <span className="text-emerald-600 dark:text-emerald-400 shrink-0 hidden sm:inline">· @工作流</span>
              <span className="text-cyan-600 dark:text-cyan-400 shrink-0 hidden sm:inline">· /指令</span>
              <span className="text-violet-600 dark:text-violet-400 shrink-0 hidden md:inline">· 创建任务</span>
              <span className="text-amber-600 dark:text-amber-400 shrink-0 hidden md:inline">· 📎文件上传</span>
            </>
          )}
        </span>
        <span className="ml-auto flex items-center gap-2 shrink-0">
          {!groupMode && (
            <ChatExecutionSettings
              value={executionPolicy}
              onChange={onExecutionPolicyChange}
            />
          )}
          <span className="tabular-nums">{input.length} 字</span>
        </span>
      </div>
    </footer>
  )
}
