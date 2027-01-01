'use client'

import { useAppStore, ViewKey } from '@/lib/store'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Search, Command, Activity, Menu, Sparkles, CreditCard } from 'lucide-react'
import { useEffect, useState } from 'react'
import { NotificationsPopover } from '@/components/app/notifications-popover'
import { getPwaInstallState, isStandaloneDisplay, type BeforeInstallPromptEvent } from '@/lib/pwa'
import { cn } from '@/lib/utils'

const VIEW_TITLES: Record<ViewKey, { title: string; subtitle: string }> = {
  dashboard: { title: '仪表盘', subtitle: '平台总览与实时运行状态' },
  agents: { title: '智能体管理', subtitle: '创建、配置与编排智能体' },
  chat: { title: '智能体对话', subtitle: '与智能体进行多轮交互' },
  tasks: { title: '任务编排', subtitle: '任务分配、跟踪与执行' },
  personal: { title: 'Personal Agent', subtitle: '今日简报、长期目标与后台推进' },
  workflows: { title: '工作流编排', subtitle: '多智能体协作画布' },
  skills: { title: '技能管理', subtitle: '技能与模板管理' },
  knowledge: { title: '知识库', subtitle: '文档管理与智能体调用' },
  workspace: { title: '工作空间', subtitle: '文件预览与在线编辑' },
  memory: { title: '记忆与做梦', subtitle: '查看智能体记忆、触发做梦、管理记忆条目' },
  analytics: { title: '数据中心', subtitle: '用量分析与成本统计' },
  feed: { title: '最新动态', subtitle: 'AI 资讯与论文追踪' },
  settings: { title: '平台设置', subtitle: '系统配置与平台偏好' },
  users: { title: '用户管理', subtitle: '用户账号与权限管理' },
  billing: { title: '计费流水', subtitle: '全站支付订单与人工对账' },
  plans: { title: '套餐与用量', subtitle: '当前订阅、额度用量与升级入口' },
}

export function Header() {
  const { view, setMobileSidebarOpen, setView, setCommandOpen } = useAppStore()
  const info = VIEW_TITLES[view]
  const [time, setTime] = useState('')
  const [standalone, setStandalone] = useState(false)
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null)

  useEffect(() => {
    const update = () => {
      const d = new Date()
      setTime(d.toLocaleTimeString('zh-CN', { hour12: false }))
    }
    update()
    const t = setInterval(update, 1000)
    return () => clearInterval(t)
  }, [])

  useEffect(() => {
    setStandalone(isStandaloneDisplay())
    const media = window.matchMedia('(display-mode: standalone)')
    const onChange = () => setStandalone(isStandaloneDisplay())
    const onInstallPrompt = (event: Event) => {
      event.preventDefault()
      setInstallPrompt(event as BeforeInstallPromptEvent)
    }
    const onInstalled = () => {
      setInstallPrompt(null)
      setStandalone(true)
    }
    media.addEventListener?.('change', onChange)
    window.addEventListener('beforeinstallprompt', onInstallPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      media.removeEventListener?.('change', onChange)
      window.removeEventListener('beforeinstallprompt', onInstallPrompt)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  const installState = getPwaInstallState(Boolean(installPrompt), standalone)
  const handleInstall = async () => {
    if (!installPrompt) return
    await installPrompt.prompt()
    const choice = await installPrompt.userChoice
    if (choice.outcome === 'accepted') setInstallPrompt(null)
  }

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-border bg-background/80 px-4 sm:px-6 backdrop-blur-xl">
      {/* Mobile menu button */}
      <Button
        variant="ghost"
        size="icon"
        className="lg:hidden h-9 w-9 shrink-0"
        onClick={() => setMobileSidebarOpen(true)}
        aria-label="打开菜单"
      >
        <Menu className="h-5 w-5" />
      </Button>

      <div className="flex flex-col min-w-0">
        <h1 className="text-base font-semibold leading-tight truncate">{info.title}</h1>
        <p className="text-xs text-muted-foreground leading-tight truncate hidden sm:block">{info.subtitle}</p>
      </div>

      <div className="ml-auto flex items-center gap-2">
        <div className="relative hidden md:block">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="搜索智能体、任务、论文…"
            className="h-9 w-48 lg:w-64 pl-9 pr-12 bg-muted/40 border-0 cursor-pointer"
            readOnly
            onClick={() => setCommandOpen(true)}
            aria-label="搜索"
          />
          <kbd className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 select-none rounded border bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground hidden lg:inline">
            <Command className="inline h-2.5 w-2.5" />K
          </kbd>
        </div>

        <div className="hidden xl:flex items-center gap-1.5 rounded-lg border border-border bg-muted/40 px-2.5 py-1.5">
          <Activity className="h-3.5 w-3.5 text-emerald-500" />
          <span className="text-xs font-mono text-muted-foreground">{time}</span>
        </div>

        {installState === 'installed' && (
          <span className={cn('hidden items-center gap-1 rounded-lg bg-emerald-500/10 px-2 py-1 text-[10px] font-medium text-emerald-600 sm:inline-flex dark:text-emerald-400')}>
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            桌面模式
          </span>
        )}
        {installState === 'available' && (
          <Button
            variant="ghost"
            size="sm"
            className="h-9 gap-1.5 text-xs"
            onClick={() => void handleInstall()}
            title="安装为桌面应用"
          >
            <Sparkles className="h-3.5 w-3.5 text-emerald-500" />
            <span className="hidden sm:inline">安装</span>
          </Button>
        )}

        <Button
          variant="ghost"
          size="sm"
          className="h-9 gap-1.5 text-xs"
          onClick={() => setView('plans')}
        >
          <CreditCard className="h-3.5 w-3.5 text-emerald-500" />
          <span className="hidden sm:inline">套餐</span>
        </Button>

        <NotificationsPopover />

        <Button
          onClick={() => setView('skills')}
          className="h-9 gap-1.5 bg-gradient-to-br from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white shadow-sm shrink-0"
        >
          <Sparkles className="h-4 w-4" />
          <span className="hidden sm:inline">新建</span>
        </Button>
      </div>
    </header>
  )
}
