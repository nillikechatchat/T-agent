'use client'

import { Github, Heart, Cpu, Globe } from 'lucide-react'
import { Badge } from '@/components/ui/badge'

export function Footer() {
  return (
    <footer className="mt-auto border-t border-border bg-background/60 px-6 py-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <span className="font-semibold text-foreground">AgentForge</span>
          <Badge variant="outline" className="h-5 gap-1 text-[10px] font-normal">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 pulse-ring" />
            服务正常
          </Badge>
          <span className="hidden sm:inline">© 2025 智能体管理平台</span>
        </div>
        <div className="flex items-center gap-4 text-xs text-muted-foreground">
          <span className="flex items-center gap-1">
            <Cpu className="h-3 w-3" />
            GLM-4.6
          </span>
          <span className="flex items-center gap-1">
            <Globe className="h-3 w-3" />
            联网检索已启用
          </span>
          <span className="flex items-center gap-1">
            构建于
            <Heart className="h-3 w-3 text-rose-500 fill-rose-500" />
            Next.js 16
          </span>
        </div>
      </div>
    </footer>
  )
}
