'use client'

import { useEffect, useState } from 'react'
import {
  Check,
  ChevronUp,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Timer,
} from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { useCurrentUser } from '@/lib/use-current-user-role'
import { apiFetch } from '@/lib/api'
import type {
  ChatAuthorizationMode,
  ChatExecutionPreferences,
  ChatToolRoundSetting,
} from '@/lib/chat-execution-policy'

interface ChatExecutionSettingsProps {
  value: ChatExecutionPreferences
  onChange: (next: ChatExecutionPreferences) => void
}

interface UsageQuotaSnapshot {
  enabled: boolean
  unlimited: boolean
  tokensUsed: number
  tokensLimit: number
  costUsed: number
  costLimit: number
  resetAt: string
  planId?: string | null
  planName?: string | null
}

const AUTHORIZATION_OPTIONS: Array<{
  value: ChatAuthorizationMode
  label: string
  description: string
}> = [
  {
    value: 'confirm_each',
    label: '逐次确认',
    description: '除只读工具外，每次工具调用都先审批',
  },
  {
    value: 'on_exception',
    label: '异常确认',
    description: '高风险工具触发审批，低风险操作自动执行',
  },
  {
    value: 'post_audit',
    label: '仅审计',
    description: '不叠加协作确认；系统内置审批规则仍会生效',
  },
  {
    value: 'full_access',
    label: '全部放权',
    description: '跳过交互式审批直接执行，保留危险操作硬拦截与审计',
  },
]

const TOOL_ROUND_OPTIONS: Array<{
  key: string
  label: string
  setting: ChatToolRoundSetting
  hint: string
}> = [
  {
    key: 'auto',
    label: '自动',
    setting: { mode: 'auto' },
    hint: '按任务复杂度自适应，通常为 5-50 轮',
  },
  {
    key: 'limited:5',
    label: '5 轮',
    setting: { mode: 'limited', maxRounds: 5 },
    hint: '适合快速查询与单步操作',
  },
  {
    key: 'limited:10',
    label: '10 轮',
    setting: { mode: 'limited', maxRounds: 10 },
    hint: '适合常规多步骤任务',
  },
  {
    key: 'limited:25',
    label: '25 轮',
    setting: { mode: 'limited', maxRounds: 25 },
    hint: '适合代码修改与多工具编排',
  },
  {
    key: 'limited:50',
    label: '50 轮',
    setting: { mode: 'limited', maxRounds: 50 },
    hint: '适合较长链路任务',
  },
  {
    key: 'unlimited',
    label: '不限',
    setting: { mode: 'unlimited' },
    hint: '不设显式轮次上限；仍受重复循环保护与服务端超时约束',
  },
]

function getToolRoundKey(setting: ChatToolRoundSetting): string {
  if (setting.mode === 'limited') return `limited:${setting.maxRounds ?? 10}`
  return setting.mode
}

export function ChatExecutionSettings({
  value,
  onChange,
}: ChatExecutionSettingsProps) {
  const [open, setOpen] = useState(false)
  const [quota, setQuota] = useState<UsageQuotaSnapshot | null>(null)
  const currentUser = useCurrentUser()
  const canUseFullAccess = currentUser === null || currentUser.role === 'admin'

  useEffect(() => {
    let cancelled = false
    apiFetch('/api/usage/quota', { cache: 'no-store' })
      .then((res) => res.json())
      .then((data: { quota?: UsageQuotaSnapshot }) => {
        if (!cancelled && data?.quota) setQuota(data.quota)
      })
      .catch(() => {
        // 配额状态是附加信息，加载失败不影响输入与发送
      })
    return () => {
      cancelled = true
    }
  }, [])
  const authorization =
    AUTHORIZATION_OPTIONS.find((option) => option.value === value.authorization) ??
    AUTHORIZATION_OPTIONS[1]
  const selectedRoundKey = getToolRoundKey(value.toolRounds)
  const toolRound =
    TOOL_ROUND_OPTIONS.find((option) => option.key === selectedRoundKey) ??
    TOOL_ROUND_OPTIONS[0]
  const isFullAccess = value.authorization === 'full_access'
  const isUnlimited = value.toolRounds.mode === 'unlimited'
  const roundLabel =
    value.toolRounds.mode === 'auto'
      ? '自动轮次'
      : value.toolRounds.mode === 'unlimited'
        ? '不限轮次'
        : `${value.toolRounds.maxRounds ?? 10} 轮`

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="设置本会话执行策略"
          aria-expanded={open}
          title="设置授权级别与工具轮次"
          className={cn(
            'inline-flex h-7 max-w-full shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-[10px] transition-colors outline-none focus-visible:ring-2',
            isFullAccess
              ? 'border-rose-500/40 bg-rose-500/10 text-rose-600 hover:bg-rose-500/15 focus-visible:ring-rose-500/40 dark:text-rose-400'
              : isUnlimited
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-600 hover:bg-amber-500/15 focus-visible:ring-amber-500/40 dark:text-amber-400'
                : 'border-border bg-muted/30 text-muted-foreground hover:bg-emerald-500/10 hover:text-emerald-600 focus-visible:ring-emerald-500/40 dark:hover:text-emerald-400'
          )}
        >
          <SlidersHorizontal className="h-3 w-3 shrink-0" />
          <span className="truncate">
            <span className="font-medium">{authorization.label}</span>
            <span className="mx-1 opacity-50">·</span>
            <span>{roundLabel}</span>
          </span>
          <ChevronUp
            className={cn(
              'h-3 w-3 shrink-0 transition-transform',
              open && 'rotate-180'
            )}
          />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        side="top"
        sideOffset={8}
        className="w-[min(22rem,calc(100vw-1.5rem))] p-0"
      >
        <div className="border-b border-border px-3 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold">本会话执行策略</span>
            <span className="text-[10px] text-muted-foreground">发送前可随时切换</span>
          </div>
          <p className="mt-1 text-[10px] leading-relaxed text-muted-foreground">
            授权级别与工具轮次仅影响当前会话后续消息。
          </p>
        </div>

        <div className="space-y-3 p-3">
          <section aria-label="授权级别">
            <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
              授权级别
            </div>
            <div className="space-y-1">
              {AUTHORIZATION_OPTIONS.map((option) => {
                const selected = option.value === value.authorization
                const disabled = option.value === 'full_access' && !canUseFullAccess
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={selected}
                    disabled={disabled}
                    onClick={() => onChange({ ...value, authorization: option.value })}
                    className={cn(
                      'flex w-full items-start gap-2 rounded-lg border px-2 py-2 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40',
                      disabled && 'cursor-not-allowed opacity-45',
                      selected
                        ? option.value === 'full_access'
                          ? 'border-rose-500/50 bg-rose-500/10'
                          : 'border-emerald-500/40 bg-emerald-500/10'
                        : 'border-transparent hover:border-border hover:bg-muted/50'
                    )}
                  >
                    <span
                      className={cn(
                        'mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border',
                        selected
                          ? option.value === 'full_access'
                            ? 'border-rose-500 bg-rose-500 text-white'
                            : 'border-emerald-500 bg-emerald-500 text-white'
                          : 'border-muted-foreground/40'
                      )}
                    >
                      {selected && <Check className="h-2.5 w-2.5" />}
                    </span>
                    <span className="min-w-0">
                      <span
                        className={cn(
                          'block text-[11px] font-medium',
                          option.value === 'full_access' && selected
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-foreground'
                        )}
                      >
                        {option.label}
                      </span>
                      <span className="mt-0.5 block text-[10px] leading-relaxed text-muted-foreground">
                        {disabled
                          ? '仅管理员可用；普通账号保留交互式审批与审计'
                          : option.description}
                      </span>
                    </span>
                  </button>
                )
              })}
            </div>
          </section>

          <section aria-label="工具轮次">
            <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium">
              <Timer className="h-3.5 w-3.5 text-cyan-500" />
              工具轮次
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {TOOL_ROUND_OPTIONS.map((option) => {
                const selected = option.key === selectedRoundKey
                return (
                  <button
                    key={option.key}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => onChange({ ...value, toolRounds: option.setting })}
                    className={cn(
                      'rounded-md border px-2 py-1.5 text-[10px] font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/40',
                      selected
                        ? 'border-cyan-500/50 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300'
                        : 'border-border text-muted-foreground hover:bg-muted/50 hover:text-foreground'
                    )}
                  >
                    {option.label}
                  </button>
                )
              })}
            </div>
            <p className="mt-1.5 text-[10px] leading-relaxed text-muted-foreground">
              {toolRound.hint}
            </p>
          </section>

          {isFullAccess && (
            <div className="flex gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-2 text-[10px] leading-relaxed text-rose-700 dark:text-rose-300">
              <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                全部放权会跳过交互式审批，但危险操作硬拦截、工具守卫与工具调用审计仍然生效。
              </span>
            </div>
          )}

          {quota?.enabled && (
            <div className="rounded-lg border border-border bg-muted/30 px-2.5 py-2 text-[10px] leading-relaxed text-muted-foreground">
              <div className="mb-1 flex items-center justify-between">
                <span className="font-medium text-foreground">今日用量</span>
                <span>
                  {quota.planName
                    ? quota.planName
                    : quota.unlimited
                      ? '管理员不限'
                      : '配额内可用'}
                </span>
              </div>
              {quota.tokensLimit > 0 && (
                <div>
                  token {quota.tokensUsed.toLocaleString()} / {quota.tokensLimit.toLocaleString()}
                </div>
              )}
              {quota.costLimit > 0 && (
                <div>
                  费用 ¥{quota.costUsed.toFixed(4)} / ¥{quota.costLimit}
                </div>
              )}
              <div className="mt-0.5 opacity-70">
                {new Date(quota.resetAt).toLocaleString()} 重置
              </div>
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
