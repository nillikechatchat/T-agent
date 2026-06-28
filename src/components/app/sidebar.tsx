'use client'

import { useAppStore, ViewKey } from '@/lib/store'
import { cn } from '@/lib/utils'
import { PLATFORM_VERSION } from '@/lib/version'
import { FALLBACK_MODEL } from '@/lib/constants'
import {
  LayoutDashboard,
  Bot,
  MessageSquare,
  CheckSquare,
  BarChart3,
  Settings,
  Sparkles,
  ChevronLeft,
  Zap,
  Moon,
  Sun,
  Workflow,
  X,
  FolderOpen,
  BookOpen,
  Users,
  Brain,
  Newspaper,
  FileText,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger, TooltipProvider } from '@/components/ui/tooltip'
import { useTheme } from 'next-themes'
import { useEffect, useState } from 'react'
import { AVAILABLE_MODELS } from '@/lib/models'

// 将模型 ID 转换为用户可读的模型名称
// 1. custom: 前缀的自定义模型：解析出真实模型 ID（最后一段）
// 2. 回退：直接显示原始 ID
function getModelDisplayName(modelId: string): string {
  if (modelId.startsWith('custom:')) {
    const parts = modelId.split(':')
    return parts[parts.length - 1]
  }
  const builtin = AVAILABLE_MODELS.find((m) => m.id === modelId)
  if (builtin) return builtin.name
  return modelId
}

interface NavItem {
  key: ViewKey
  label: string
  icon: typeof LayoutDashboard
  desc: string
  badge?: string
  isNew?: boolean
  group: string // 分组标识，用于渲染分组分隔
}

const NAV_ITEMS: NavItem[] = [
  // 核心功能区
  { key: 'dashboard', label: '仪表盘', icon: LayoutDashboard, desc: '总览平台运行状态', group: '核心' },
  { key: 'agents', label: '智能体', icon: Bot, desc: '创建与管理智能体', group: '核心' },
  { key: 'chat', label: '对话', icon: MessageSquare, desc: '与智能体实时对话', group: '核心' },
  { key: 'tasks', label: '任务', icon: CheckSquare, desc: '任务跟踪与待办', group: '核心' },
  // 编排区
  { key: 'workflows', label: '工作流', icon: Workflow, desc: '多智能体协作画布', group: '编排' },
  // 生态区
  { key: 'skills', label: '技能市场', icon: Sparkles, desc: '技能与模板管理', group: '生态' },
  { key: 'knowledge', label: '知识库', icon: BookOpen, desc: '文档管理与智能体调用', group: '生态' },
  { key: 'workspace', label: '工作空间', icon: FolderOpen, desc: '智能体产物草稿与文件编辑', group: '生态' },
  { key: 'memory', label: '记忆', icon: Brain, desc: '记忆与做梦管理', group: '生态' },
  // 分析区
  { key: 'analytics', label: '数据中心', icon: BarChart3, desc: '用量分析与成本统计', group: '分析' },
  { key: 'feed', label: '最新动态', icon: Newspaper, desc: 'AI 资讯与论文追踪', group: '分析' },
  // 系统
  { key: 'settings', label: '设置', icon: Settings, desc: '平台与系统配置', group: '系统' },
  { key: 'users', label: '用户管理', icon: Users, desc: '用户账号与权限管理', group: '系统' },
]

function SidebarContent() {
  const { view, setView, sidebarCollapsed, toggleSidebar, setMobileSidebarOpen } = useAppStore()
  // 平台配置的默认模型，挂载时从 /api/settings 读取，避免硬编码显示
  const [configuredDefaultModel, setConfiguredDefaultModel] = useState(FALLBACK_MODEL)

  useEffect(() => {
    fetch('/api/settings')
      .then((res) => res.json())
      .then((data) => {
        // settings API 返回结构：{ settings: { "general.defaultModel": { value } } }
        const defaultModel = data.settings?.['general.defaultModel']?.value
        if (defaultModel) {
          setConfiguredDefaultModel(defaultModel)
        }
      })
      .catch(() => {})
  }, [])
  const { theme, setTheme } = useTheme()

  return (
    <TooltipProvider delayDuration={0}>
      <aside
        className={cn(
          'relative flex h-full flex-col border-r border-border bg-sidebar text-sidebar-foreground transition-all duration-300',
          sidebarCollapsed ? 'w-[72px]' : 'w-64'
        )}
      >
        {/* Logo */}
        <div className="flex items-center gap-3 px-4 h-16 border-b border-sidebar-border shrink-0">
          <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-lg shadow-emerald-500/20">
            <Sparkles className="h-5 w-5" />
            <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-emerald-400 pulse-ring" />
          </div>
          {!sidebarCollapsed && (
            <div className="flex flex-col leading-tight flex-1 min-w-0">
              <span className="text-sm font-bold tracking-tight">T-agent</span>
              <span className="text-[10px] text-muted-foreground">智能体管理平台</span>
            </div>
          )}
          {/* Mobile close button */}
          <button
            onClick={() => setMobileSidebarOpen(false)}
            className="lg:hidden p-1.5 rounded-md hover:bg-sidebar-accent text-muted-foreground"
            aria-label="关闭菜单"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Nav */}
        <nav className="flex-1 overflow-y-auto scrollbar-thin px-2 py-3">
          <div className="space-y-1">
            {NAV_ITEMS.map((item, idx) => {
              const active = view === item.key
              const Icon = item.icon
              // 当分组变化时渲染分组标题（首项除外）
              const showGroupHeader = idx > 0 && NAV_ITEMS[idx - 1].group !== item.group
              return (
                <div key={item.key}>
                  {showGroupHeader && (
                    sidebarCollapsed ? (
                      <div className="my-2 mx-3 border-t border-sidebar-border/60" />
                    ) : (
                      <div className="px-3 pt-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">
                        {item.group}
                      </div>
                    )
                  )}
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        onClick={() => setView(item.key)}
                        className={cn(
                          'group relative flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-all duration-200',
                          active
                            ? 'bg-sidebar-accent text-sidebar-accent-foreground shadow-sm shadow-emerald-500/10'
                            : 'text-muted-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-foreground hover:translate-x-0.5',
                          sidebarCollapsed && 'justify-center'
                        )}
                      >
                        {active && (
                          <>
                            <span className="absolute left-0 top-1/2 h-5 w-1 -translate-y-1/2 rounded-r-full bg-gradient-to-b from-emerald-500 to-teal-600 transition-all duration-300" />
                            <span className="absolute inset-0 rounded-lg bg-gradient-to-r from-emerald-500/5 to-teal-500/5 pointer-events-none" />
                          </>
                        )}
                        <Icon className={cn('h-[18px] w-[18px] shrink-0 transition-transform duration-200', active && 'text-emerald-500 scale-110 group-hover:scale-110')} />
                        {!sidebarCollapsed && (
                          <>
                            <span className="truncate flex-1 text-left">{item.label}</span>
                            {item.isNew && (
                              <Badge className="h-4 text-[9px] px-1 py-0 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-0">
                                NEW
                              </Badge>
                            )}
                          </>
                        )}
                      </button>
                    </TooltipTrigger>
                    {sidebarCollapsed && (
                      <TooltipContent side="right" className="flex flex-col gap-0.5">
                        <span className="font-medium flex items-center gap-1.5">
                          {item.label}
                          {item.isNew && <span className="text-[9px] text-emerald-500">NEW</span>}
                        </span>
                        <span className="text-xs text-muted-foreground">{item.desc}</span>
                      </TooltipContent>
                    )}
                  </Tooltip>
                </div>
              )
            })}
          </div>

          {!sidebarCollapsed && (
            <div className="mt-6 rounded-xl border border-sidebar-border bg-gradient-to-br from-emerald-500/5 to-teal-500/5 p-3">
              <div className="flex items-center gap-2 mb-2">
                <Zap className="h-3.5 w-3.5 text-emerald-500" />
                <span className="text-xs font-semibold">平台状态</span>
              </div>
              <div className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">运行中</span>
                  <Badge variant="secondary" className="h-4 text-[10px] px-1.5 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">在线</Badge>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">模型</span>
                  <span className="font-mono">{getModelDisplayName(configuredDefaultModel)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">版本</span>
                  <span className="font-mono">{PLATFORM_VERSION}</span>
                </div>
              </div>
            </div>
          )}
        </nav>

        {/* Footer */}
        <div className="border-t border-sidebar-border p-2 space-y-1 shrink-0">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                asChild
                className={cn('w-full justify-start gap-3 text-muted-foreground hover:text-foreground', sidebarCollapsed && 'justify-center px-0')}
              >
                <a href="/api/api-docs" target="_blank" rel="noreferrer">
                  <FileText className="h-[18px] w-[18px]" />
                  {!sidebarCollapsed && <span>API 文档</span>}
                </a>
              </Button>
            </TooltipTrigger>
            {sidebarCollapsed && <TooltipContent side="right">API 文档</TooltipContent>}
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
                className={cn('w-full justify-start gap-3 text-muted-foreground hover:text-foreground', sidebarCollapsed && 'justify-center px-0')}
              >
                {theme === 'dark' ? <Sun className="h-[18px] w-[18px] icon-spin-hover" /> : <Moon className="h-[18px] w-[18px] icon-spin-hover" />}
                {!sidebarCollapsed && <span>切换主题</span>}
              </Button>
            </TooltipTrigger>
            {sidebarCollapsed && <TooltipContent side="right">切换主题</TooltipContent>}
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                onClick={toggleSidebar}
                className={cn('hidden lg:flex w-full justify-start gap-3 text-muted-foreground hover:text-foreground', sidebarCollapsed && 'justify-center px-0')}
              >
                <ChevronLeft className={cn('h-[18px] w-[18px] transition-transform', sidebarCollapsed && 'rotate-180')} />
                {!sidebarCollapsed && <span>收起</span>}
              </Button>
            </TooltipTrigger>
            {sidebarCollapsed && <TooltipContent side="right">展开侧栏</TooltipContent>}
          </Tooltip>
        </div>
      </aside>
    </TooltipProvider>
  )
}

export function Sidebar() {
  const { mobileSidebarOpen, setMobileSidebarOpen } = useAppStore()

  // Close on Escape & lock scroll when open
  useEffect(() => {
    if (!mobileSidebarOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileSidebarOpen(false)
    }
    window.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [mobileSidebarOpen, setMobileSidebarOpen])

  return (
    <>
      {/* Desktop sidebar */}
      <div className="hidden lg:block shrink-0">
        <SidebarContent />
      </div>

      {/* Mobile drawer */}
      <div
        className={cn(
          'lg:hidden fixed inset-0 z-50 transition-all duration-300',
          mobileSidebarOpen ? 'visible' : 'invisible'
        )}
      >
        {/* Backdrop */}
        <div
          className={cn(
            'absolute inset-0 bg-black/50 backdrop-blur-sm transition-opacity duration-300',
            mobileSidebarOpen ? 'opacity-100' : 'opacity-0'
          )}
          onClick={() => setMobileSidebarOpen(false)}
        />
        {/* Drawer */}
        <div
          className={cn(
            'absolute left-0 top-0 h-full transition-transform duration-300 ease-out',
            mobileSidebarOpen ? 'translate-x-0' : '-translate-x-full'
          )}
        >
          <SidebarContent />
        </div>
      </div>
    </>
  )
}
