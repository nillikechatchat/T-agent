'use client'

import { ChatInput } from '@/components/chat/chat-input'
import type { Agent, GroupConversation, MentionCandidate, UploadedFile } from '@/components/chat/types'
import type { ChatExecutionPreferences } from '@/lib/chat-execution-policy'
import type { SlashCommand } from '@/lib/chat-slash-commands'

export interface InputAreaProps {
  groupMode: boolean
  sending: boolean
  input: string
  currentConv: boolean
  hasGroupConv: boolean
  onInputChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => void
  onKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void
  onClearInput: () => void
  onSend: () => void
  onStop: () => void
  textareaRef: React.RefObject<HTMLTextAreaElement | null>
  fileInputRef: React.RefObject<HTMLInputElement | null>
  mentionQuery: string | null
  mentionCandidates: MentionCandidate[]
  mentionIndex: number
  onInsertMention: (name: string) => void
  uploadedFile: UploadedFile | null
  onFileUpload: (e: React.ChangeEvent<HTMLInputElement>) => void
  onClearUploadedFile: () => void
  onDropFile?: (file: File) => void
  uploadHint?: string | null
  uploading?: boolean
  onQuickCommand: (prompt: string) => void
  slashCommands: SlashCommand[]
  slashCommandIndex: number
  onSelectSlashCommand: (command: SlashCommand) => void
  currentAgent: Agent | null
  currentGroupConv: GroupConversation | null
  executionPolicy: ChatExecutionPreferences
  onExecutionPolicyChange: (next: ChatExecutionPreferences) => void
}

export function InputArea({
  groupMode,
  sending,
  input,
  currentConv,
  hasGroupConv,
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
  uploadHint,
  uploading,
  onQuickCommand,
  slashCommands,
  slashCommandIndex,
  onSelectSlashCommand,
  currentAgent,
  currentGroupConv,
  executionPolicy,
  onExecutionPolicyChange,
}: InputAreaProps) {
  if (!(currentConv || (groupMode && hasGroupConv))) return null

  return (
    <ChatInput
      groupMode={groupMode}
      sending={sending}
      input={input}
      onInputChange={onInputChange}
      onKeyDown={onKeyDown}
      onClearInput={onClearInput}
      onSend={onSend}
      onStop={onStop}
      textareaRef={textareaRef}
      fileInputRef={fileInputRef}
      mentionQuery={mentionQuery}
      mentionCandidates={mentionCandidates}
      mentionIndex={mentionIndex}
      onInsertMention={onInsertMention}
      uploadedFile={uploadedFile}
      onFileUpload={onFileUpload}
      onClearUploadedFile={onClearUploadedFile}
      onDropFile={onDropFile}
      uploadHint={uploadHint}
      uploading={uploading}
      onQuickCommand={onQuickCommand}
      slashCommands={slashCommands}
      slashCommandIndex={slashCommandIndex}
      onSelectSlashCommand={onSelectSlashCommand}
      currentAgent={currentAgent}
      currentGroupConv={currentGroupConv}
      executionPolicy={executionPolicy}
      onExecutionPolicyChange={onExecutionPolicyChange}
    />
  )
}
