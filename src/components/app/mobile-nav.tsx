'use client'

// ====================================================
// 移动端底部导航栏
// 屏幕宽度 < 768px 时替代侧边栏
// ====================================================

import { useAppStore, type ViewKey } from '@/lib/store'
import { cn } from '@/lib/utils'
import {
  LayoutDashboard,
  MessageSquare,
  CheckSquare,
  Bot,
  MoreHorizontal,
} from 'lucide-react'
import { useState } from 'react'

const NAV_ITEMS: Array<{ key: ViewKey; label: string; icon: typeof LayoutDashboard }> = [
  { key: 'dashboard', label: '首页', icon: LayoutDashboard },
  { key: 'chat', label: '对话', icon: MessageSquare },
  { key: 'tasks', label: '任务', icon: CheckSquare },
  { key: 'agents', label: '智能体', icon: Bot },
]

export function MobileNav() {
  const { view, setView } = useAppStore()
  const [showMore, setShowMore] = useState(false)

  const moreItems: Array<{ key: ViewKey; label: string }> = [
    { key: 'personal', label: 'Personal' },
    { key: 'workflows', label: '工作流' },
    { key: 'skills', label: '技能管理' },
    { key: 'knowledge', label: '知识库' },
    { key: 'workspace', label: '工作空间' },
    { key: 'memory', label: '记忆' },
    { key: 'analytics', label: '数据中心' },
    { key: 'feed', label: '最新动态' },
    { key: 'settings', label: '设置' },
    { key: 'users', label: '用户管理' },
    { key: 'plans', label: '套餐用量' },
    { key: 'billing', label: '计费流水' },
  ]

  return (
    <>
      {/* 更多菜单浮层 */}
      {showMore && (
        <div className="fixed inset-0 z-40 md:hidden" onClick={() => setShowMore(false)}>
          <div className="absolute bottom-14 left-2 right-2 rounded-xl border border-border bg-card shadow-2xl p-2 grid grid-cols-3 gap-1">
            {moreItems.map((item) => (
              <button
                key={item.key}
                onClick={(e) => {
                  e.stopPropagation()
                  setView(item.key)
                  setShowMore(false)
                }}
                className={cn(
                  'flex flex-col items-center gap-1 rounded-lg px-2 py-2.5 text-[11px] transition-colors',
                  view === item.key
                    ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                    : 'text-muted-foreground hover:bg-muted'
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 底部导航栏 */}
      <nav className="fixed bottom-0 left-0 right-0 z-50 border-t border-border bg-card/95 backdrop-blur-sm md:hidden">
        <div className="flex items-center justify-around h-14">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon
            const isActive = view === item.key
            return (
              <button
                key={item.key}
                onClick={() => setView(item.key)}
                className={cn(
                  'flex flex-col items-center gap-0.5 px-3 py-1 rounded-lg transition-colors min-w-[48px]',
                  isActive
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-muted-foreground'
                )}
              >
                <Icon className={cn('h-5 w-5', isActive && 'text-emerald-500')} />
                <span className="text-[10px] font-medium">{item.label}</span>
                {isActive && <div className="w-4 h-0.5 rounded-full bg-emerald-500 mt-0.5" />}
              </button>
            )
          })}
          <button
            onClick={() => setShowMore(!showMore)}
            className={cn(
              'flex flex-col items-center gap-0.5 px-3 py-1 rounded-lg transition-colors min-w-[48px]',
              showMore
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-muted-foreground'
            )}
          >
            <MoreHorizontal className="h-5 w-5" />
            <span className="text-[10px] font-medium">更多</span>
          </button>
        </div>
      </nav>
    </>
  )
}
