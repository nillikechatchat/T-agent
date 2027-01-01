'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  ArrowRight,
  CheckCircle2,
  Circle,
  Compass,
  MessageSquare,
  RotateCcw,
  Sparkles,
  UserRound,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { useAppStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { buildViewDeepLink } from '@/lib/workspace-deep-links'

interface ActivationStatus {
  completed: boolean
  dismissed: boolean
  hasConversation: boolean
  hasPersonalAgent: boolean
  hasModelProvider: boolean
  modelProviderName?: string | null
  steps: {
    conversation: boolean
    personal: boolean
    provider: boolean
  }
}

export function ActivationCard() {
  const {
    setView,
    setSelectedAgentId,
    setSelectedConversationId,
    activationGuideDismissed,
    setActivationGuideDismissed,
  } = useAppStore()
  const [status, setStatus] = useState<ActivationStatus | null>(null)

  const loadStatus = useCallback(async () => {
    try {
      const data = await api<{ activation: ActivationStatus }>('/api/onboarding/activation', {
        cache: 'no-store',
      })
      setStatus((prev) => {
        if (prev && prev.completed && data.activation.completed) return prev
        return data.activation
      })
    } catch {
      setStatus(null)
    }
  }, [])

  useEffect(() => {
    void loadStatus()
    const refresh = () => void loadStatus()
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [loadStatus])

  const dismiss = async () => {
    setActivationGuideDismissed(true)
    setStatus((prev) => prev ? { ...prev, dismissed: true } : prev)
    try {
      await api('/api/onboarding/activation', {
        method: 'POST',
        body: JSON.stringify({ action: 'dismiss' }),
      })
    } catch {
      void loadStatus()
    }
  }

  const openChat = async () => {
    try {
      const data = await api<{ agents: Array<{ id: string; type: string; status: string }> }>('/api/agents')
      const preferred = data.agents.find((a) => a.type === 'assistant' && a.status === 'active')
        ?? data.agents.find((a) => a.type === 'personal' && a.status === 'active')
        ?? data.agents.find((a) => a.status === 'active')
        ?? data.agents[0]
      if (preferred) setSelectedAgentId(preferred.id)
      const conversationRes = await api<{ conversations: Array<{ id: string }> }>(
        `/api/conversations${preferred ? `?agentId=${encodeURIComponent(preferred.id)}` : ''}`
      ).catch(() => ({ conversations: [] }))
      if (conversationRes.conversations[0]?.id) {
        setSelectedConversationId(conversationRes.conversations[0].id)
      }
    } catch {
      // 智能体加载失败时直接进入聊天页自行选择
    }
    setView('chat')
  }

  const openPersonal = async () => {
    try {
      const data = await api<{ agents: Array<{ id: string; type: string; createdBy?: string }> }>('/api/agents')
      const personal = data.agents.find((a) => a.type === 'personal' && a.createdBy)
        ?? data.agents.find((a) => a.type === 'personal')
      if (personal) setSelectedAgentId(personal.id)
      else {
        const createdRes = await api<{ agent?: { id: string; type: string } }>('/api/agents', {
          method: 'POST',
          body: JSON.stringify({ type: 'personal', name: '我的 Personal Agent' }),
        })
        if (createdRes.agent) {
          setSelectedAgentId(createdRes.agent.id)
        }
      }
    } catch {
      // 进入 Personal 视图时仍可选择智能体
    }
    setView('personal')
  }

  const openProvider = () => {
    if (typeof window !== 'undefined') {
      try {
        const url = new URL(window.location.href)
        url.search = buildViewDeepLink(url.search, 'settings')
        url.searchParams.set('tab', 'models')
        window.history.pushState({ view: 'settings' }, '', url.toString())
      } catch {
        // 地址栏不可写时仍可进入设置页
      }
    }
    setView('settings')
  }

  const openRecommended = (key: 'conversation' | 'personal' | 'provider') => {
    void api('/api/onboarding/activation', {
      method: 'POST',
      body: JSON.stringify({ step: key }),
    }).catch(() => {})
    if (key === 'conversation') void openChat()
    else if (key === 'personal') void openPersonal()
    else openProvider()
  }

  const items = [
    {
      key: 'conversation' as const,
      title: '完成第一次对话',
      desc: '选一个智能体发送首条消息，立即体验流式回复与工具执行',
      icon: MessageSquare,
      gradient: 'from-emerald-500 to-teal-600',
      done: Boolean(status?.steps.conversation),
      action: openChat,
      actionLabel: '开始对话',
    },
    {
      key: 'personal' as const,
      title: '启用 Personal Agent',
      desc: '获取今日简报、长期目标推进与主动提醒，把助手变成工作台',
      icon: UserRound,
      gradient: 'from-violet-500 to-purple-600',
      done: Boolean(status?.steps.personal),
      action: openPersonal,
      actionLabel: '打开 Personal',
    },
    {
      key: 'provider' as const,
      title: '配置模型服务商',
      desc: status?.modelProviderName
        ? `当前已接入 ${status.modelProviderName}，可继续添加备用通道`
        : '接入自有 API Key 或本地 Ollama，获得稳定且可控的模型额度',
      icon: Sparkles,
      gradient: 'from-amber-500 to-orange-600',
      done: Boolean(status?.steps.provider),
      action: openProvider,
      actionLabel: status?.steps.provider ? '管理模型' : '去配置',
    },
  ]

  const completedCount = items.filter((item) => item.done).length
  const nextStep = items.find((item) => !item.done)

  if (!status) return null

  const visible = !status.completed && !status.dismissed && !activationGuideDismissed

  if (!visible) {
    const hasPending = items.some((item) => !item.done)
    if (!hasPending) return null
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/60 bg-card/50 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5 text-xs text-muted-foreground">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600">
            <CheckCircle2 className="h-4 w-4" />
          </span>
          <span className="truncate">
            工作台已就绪 · 还可继续完善 {items.filter((item) => !item.done).length} 项设置
          </span>
        </div>
        <Button
          size="sm"
          variant="outline"
          className="h-8 rounded-lg text-xs"
          onClick={async () => {
            setActivationGuideDismissed(false)
            try {
              await api('/api/onboarding/activation', {
                method: 'POST',
                body: JSON.stringify({ action: 'restore' }),
              })
            } catch {
              // 恢复失败时仍展示本地引导
            }
            setStatus((prev) => prev ? { ...prev, dismissed: false, completed: false } : prev)
          }}
        >
          <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
          重新显示引导
        </Button>
      </div>
    )
  }

  return (
    <section className="relative overflow-hidden rounded-2xl border border-emerald-500/25 bg-gradient-to-br from-emerald-500/10 via-background to-violet-500/5 p-5">
      <div className="pointer-events-none absolute -right-12 -top-14 h-40 w-40 rounded-full bg-emerald-500/10 blur-2xl" />
      <button
        type="button"
        onClick={() => void dismiss()}
        aria-label="暂时隐藏新手引导"
        className="absolute right-3 top-3 rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <X className="h-4 w-4" />
      </button>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-lg shadow-emerald-500/20">
            <Compass className="h-6 w-6" />
          </span>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold tracking-tight">快速激活你的工作台</h2>
              <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                {completedCount}/{items.length}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              按顺序完成 3 步，解锁对话、主动助理与稳定模型接入
            </p>
          </div>
        </div>
      </div>

      <div className="mt-4 grid gap-2.5 md:grid-cols-3">
        {nextStep && (
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/8 px-3 py-2 text-[11px]">
            <span className="text-emerald-800 dark:text-emerald-300">
              下一步建议：<span className="font-semibold">{nextStep.title}</span> · {nextStep.desc}
            </span>
            <Button
              size="sm"
              className="h-7 rounded-lg px-3 text-[11px]"
              onClick={() => openRecommended(nextStep.key)}
            >
              立即开始
              <ArrowRight className="ml-1 h-3 w-3" />
            </Button>
          </div>
        )}
        {items.map((item) => {
          const Icon = item.icon
          return (
            <div
              key={item.key}
              className={cn(
                'flex flex-col justify-between rounded-xl border bg-background/80 p-3.5 transition-colors',
                item.done ? 'border-emerald-500/30' : 'border-border/70 hover:border-emerald-500/30'
              )}
            >
              <div>
                <div className="flex items-center gap-2.5">
                  <span className={cn(
                    'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-sm',
                    item.done ? 'from-emerald-500 to-teal-600' : item.gradient
                  )}>
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 text-xs font-medium">
                      <span className="truncate">{item.title}</span>
                      {item.done ? (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                      ) : (
                        <Circle className="h-3 w-3 shrink-0 text-muted-foreground/50" />
                      )}
                    </div>
                  </div>
                </div>
                <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">{item.desc}</p>
              </div>
              <Button
                size="sm"
                variant={item.done ? 'ghost' : 'outline'}
                className="mt-3 h-8 w-full justify-between rounded-lg text-[11px]"
                onClick={() => item.done ? item.action() : openRecommended(item.key)}
              >
                <span>{item.done ? '已完成 · 再次打开' : item.actionLabel}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          )
        })}
      </div>
    </section>
  )
}
