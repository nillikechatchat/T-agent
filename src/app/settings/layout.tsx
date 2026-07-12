'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/utils'
import { ShellLayout } from '@/components/app/shell-layout'
import { Settings as SettingsIcon, Bot, DollarSign, Server, Key, Plug, Palette } from 'lucide-react'

const SETTINGS_NAV = [
  { href: '/settings/general', label: '通用设置', icon: SettingsIcon },
  { href: '/settings/model', label: '默认模型/参数', icon: Bot },
  { href: '/settings/providers', label: '自定义服务商', icon: Server },
  { href: '/settings/api-keys', label: 'API Key 管理', icon: Key },
  { href: '/settings/plugins', label: '插件管理', icon: Plug },
  { href: '/settings/appearance', label: '外观主题', icon: Palette },
]

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()

  return (
    <ShellLayout>
      <div className="flex h-full">
        <nav className="w-52 shrink-0 border-r border-border p-3 space-y-1">
          <h2 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider px-2 mb-2">
            设置
          </h2>
          {SETTINGS_NAV.map((item) => {
            const Icon = item.icon
            const active = pathname === item.href
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  'flex items-center gap-2 px-2 py-1.5 rounded-md text-sm transition-colors',
                  active
                    ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-medium'
                    : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                )}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </Link>
            )
          })}
        </nav>
        <div className="flex-1 overflow-y-auto p-6">
          {children}
        </div>
      </div>
    </ShellLayout>
  )
}
