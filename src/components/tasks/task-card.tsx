'use client'

// ====================================================
// 移动端任务卡片组件
// 替代表格布局，适配小屏幕
// ====================================================

import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import {
  CheckCircle2,
  Clock,
  PlayCircle,
  Flag,
  Calendar,
  Bot,
} from 'lucide-react'

interface TaskCardProps {
  task: {
    id: string
    title: string
    description: string
    status: string
    priority: string
    progress: number
    agent?: { name: string; type: string } | null
    dueDate: string | null
  }
  onEdit?: () => void
  onExecute?: () => void
}

const STATUS_CONFIG: Record<string, { label: string; icon: typeof CheckCircle2; color: string; bg: string }> = {
  pending: { label: '待处理', icon: Clock, color: 'text-amber-600 dark:text-amber-400', bg: 'bg-amber-500/10' },
  in_progress: { label: '进行中', icon: PlayCircle, color: 'text-cyan-600 dark:text-cyan-400', bg: 'bg-cyan-500/10' },
  completed: { label: '已完成', icon: CheckCircle2, color: 'text-emerald-600 dark:text-emerald-400', bg: 'bg-emerald-500/10' },
  failed: { label: '失败', icon: Flag, color: 'text-rose-600 dark:text-rose-400', bg: 'bg-rose-500/10' },
}

const PRIORITY_CONFIG: Record<string, { label: string; color: string }> = {
  low: { label: '低', color: 'text-muted-foreground' },
  medium: { label: '中', color: 'text-amber-500' },
  high: { label: '高', color: 'text-rose-500' },
}

export function TaskCard({ task, onEdit, onExecute }: TaskCardProps) {
  const status = STATUS_CONFIG[task.status] || STATUS_CONFIG.pending
  const priority = PRIORITY_CONFIG[task.priority] || PRIORITY_CONFIG.medium
  const StatusIcon = status.icon

  return (
    <div
      className="rounded-lg border border-border bg-card p-3 space-y-2 active:bg-muted/50 transition-colors"
      onClick={onEdit}
    >
      {/* 标题行 */}
      <div className="flex items-start gap-2">
        <div className={cn('flex h-6 w-6 shrink-0 items-center justify-center rounded-md', status.bg)}>
          <StatusIcon className={cn('h-3.5 w-3.5', status.color)} />
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-sm font-medium leading-tight truncate">{task.title}</div>
          {task.description && (
            <div className="text-[11px] text-muted-foreground mt-0.5 line-clamp-2">{task.description}</div>
          )}
        </div>
      </div>

      {/* 进度条（进行中时显示） */}
      {task.status === 'in_progress' && (
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[10px]">
            <span className="text-muted-foreground">进度</span>
            <span className="font-mono tabular-nums">{task.progress}%</span>
          </div>
          <Progress value={task.progress} className="h-1" />
        </div>
      )}

      {/* 底部信息 */}
      <div className="flex items-center gap-2 flex-wrap">
        <Badge variant="outline" className={cn('text-[10px] px-1.5 py-0', status.color)}>
          {status.label}
        </Badge>
        <span className={cn('text-[10px]', priority.color)}>
          <Flag className="h-2.5 w-2.5 inline mr-0.5" />
          {priority.label}
        </span>
        {task.agent && (
          <span className="text-[10px] text-muted-foreground flex items-center gap-0.5">
            <Bot className="h-2.5 w-2.5" />
            {task.agent.name}
          </span>
        )}
        {task.dueDate && (
          <span className="text-[10px] text-muted-foreground flex items-center gap-0.5 ml-auto">
            <Calendar className="h-2.5 w-2.5" />
            {new Date(task.dueDate).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' })}
          </span>
        )}
      </div>
    </div>
  )
}
