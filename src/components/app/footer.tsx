'use client'

import { Github, Heart, Cpu, Globe, Brain, Workflow } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { PLATFORM_VERSION } from '@/lib/version'

export function Footer() {
  return (
    <footer className="mt-auto border-t border-border bg-background/60 px-4 sm:px-6 py-2.5 safe-bottom">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2 sm:gap-3 text-xs text-muted-foreground">
          <span className="font-semibold text-foreground">AgentForge</span>
          <Badge variant="outline" className="h-5 gap-1 text-[10px] font-mono font-normal">
            {PLATFORM_VERSION}
          </Badge>
          <Badge variant="outline" className="h-5 gap-1 text-[10px] font-normal">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 pulse-ring" />
            服务正常
          </Badge>
          <span className="hidden lg:inline">© {new Date().getFullYear()} 智能体管理平台</span>
        </div>
        <div className="flex items-center gap-2 sm:gap-3 text-[10px] sm:text-xs text-muted-foreground">
          <span className="flex items-center gap-1" title="多运行时支持">
            <Cpu className="h-3 w-3 text-emerald-500" />
            <span className="hidden sm:inline">多运行时</span>
          </span>
          <span className="flex items-center gap-1" title="记忆模块">
            <Brain className="h-3 w-3 text-violet-500" />
            <span className="hidden sm:inline">记忆+做梦</span>
          </span>
          <span className="flex items-center gap-1" title="工作流编排">
            <Workflow className="h-3 w-3 text-teal-500" />
            <span className="hidden sm:inline">工作流</span>
          </span>
          <span className="flex items-center gap-1" title="默认模型">
            <Globe className="h-3 w-3 text-cyan-500" />
            <span className="hidden md:inline">GLM-4.6</span>
          </span>
          <span className="hidden md:flex items-center gap-1">
            构建于
            <Heart className="h-3 w-3 text-rose-500 fill-rose-500" />
            Next.js 16
          </span>
        </div>
      </div>
    </footer>
  )
}
