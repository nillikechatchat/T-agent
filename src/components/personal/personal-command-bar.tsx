'use client'

// Personal Agent 直达指令栏：输入后自动创建会话并跳转到聊天视图执行。
// 复用聊天页完整的流式工具循环、授权级别与轮次策略，避免 Personal 页另起一套执行器。

import { useState } from 'react'
import { Send, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useAppStore } from '@/lib/store'
import { cn } from '@/lib/utils'

const QUICK_COMMANDS: Array<{ label: string; prompt: string }> = [
  {
    label: '今日重点',
    prompt: '请结合 Personal Agent 简报、长期目标与收件箱，梳理今天最值得处理的 3 件事，并直接开始推进第一步。',
  },
  {
    label: '推进目标',
    prompt: '请检查当前所有长期目标的进度与阻塞，选定最优先的一项，直接推进下一步可验证的行动。',
  },
  {
    label: '整理收件箱',
    prompt: '请整理收件箱里待处理的条目，给出判断依据；低风险条目直接归档或创建任务，其余列给我确认。',
  },
  {
    label: '生成周复盘',
    prompt: '请基于最近的简报、目标推进记录和收件箱变化，生成一份可执行的周复盘，并指出下周最优先的改进。',
  },
]

export function PersonalCommandBar({
  agentId,
  agentName,
}: {
  agentId: string
  agentName?: string
}) {
  const { setSelectedAgentId, setPendingChatPrompt, setView } = useAppStore()
  const [value, setValue] = useState('')

  const submit = (prompt: string) => {
    const text = prompt.trim()
    if (!text || !agentId) return
    setSelectedAgentId(agentId)
    setPendingChatPrompt(text)
    setValue('')
    setView('chat')
  }

  return (
    <section className="rounded-2xl border border-emerald-500/20 bg-gradient-to-br from-emerald-500/5 via-card to-card p-4 shadow-sm">
      <div className="mb-2 flex items-center gap-2">
        <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 text-white">
          <Sparkles className="h-3.5 w-3.5" />
        </span>
        <div className="min-w-0">
          <div className="text-sm font-medium">直接给 {agentName || 'Personal Agent'} 下指令</div>
          <div className="text-[11px] text-muted-foreground">
            自动进入对话执行，可继续调整授权级别与工具轮次，支持限流重试与断点恢复。
          </div>
        </div>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <Textarea
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault()
              submit(value)
            }
          }}
          rows={2}
          placeholder="例如：把这周积压的收件箱整理掉，能自动处理的直接处理，重要的留给我确认…"
          aria-label="给 Personal Agent 下指令"
          className="min-h-[56px] flex-1 resize-none text-sm"
        />
        <Button
          size="sm"
          onClick={() => submit(value)}
          disabled={!agentId || !value.trim()}
          className="h-9 shrink-0 bg-gradient-to-br from-emerald-500 to-teal-600 text-white hover:from-emerald-600 hover:to-teal-700"
        >
          <Send className="mr-1.5 h-3.5 w-3.5" />
          开始执行
        </Button>
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {QUICK_COMMANDS.map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={() => submit(item.prompt)}
            disabled={!agentId}
            className={cn(
              'rounded-full border border-border bg-background/70 px-2.5 py-1 text-[11px] text-muted-foreground transition-colors',
              'hover:border-emerald-500/40 hover:bg-emerald-500/10 hover:text-emerald-600 dark:hover:text-emerald-400',
              'disabled:cursor-not-allowed disabled:opacity-50'
            )}
          >
            {item.label}
          </button>
        ))}
      </div>
    </section>
  )
}
