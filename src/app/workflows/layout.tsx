'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/utils'
import { ShellLayout } from '@/components/app/shell-layout'
import { GitBranch, History } from 'lucide-react'

const WORKFLOWS_NAV = [
  { href: '/workflows/editor', label: '画布编辑器', icon: GitBranch },
  { href: '/workflows/history', label: '执行历史', icon: History },
]

export default function WorkflowsLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()

  return (
    <ShellLayout>
      <div className="flex h-full">
        <nav className="w-40 shrink-0 border-r border-border p-3 space-y-1">
          <h2 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider px-2 mb-2">
            工作流
          </h2>
          {WORKFLOWS_NAV.map((item) => {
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
        <div className="flex-1 overflow-hidden">
          {children}
        </div>
      </div>
    </ShellLayout>
  )
}
