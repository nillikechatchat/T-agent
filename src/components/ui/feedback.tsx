'use client'

// 通用反馈组件：空状态 / 错误状态 / 加载状态 / 区块骨架
// 设计要点：
// - 居中布局，emerald/teal 渐变色背景圆形包裹图标
// - 文字层级清晰：title 粗体、description muted
// - 深色模式适配
// - 响应式（小屏紧凑、大屏宽松）
// - 无障碍：role/status aria 标签，focus-visible 焦点环

import * as React from 'react'
import { Inbox, AlertCircle, Loader2, RefreshCw } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'

// ============= EmptyState =============
export interface EmptyStateProps {
  /** 主图标，未传则使用默认 Inbox 图标 */
  icon?: React.ReactNode
  /** 主标题（必填） */
  title: string
  /** 描述文字（次要） */
  description?: string
  /** 可选操作按钮 / 任意 React 节点 */
  action?: React.ReactNode
  /** 容器额外类名 */
  className?: string
  /** 紧凑模式（用于空间受限的侧栏内嵌） */
  compact?: boolean
}

/**
 * 空状态：用于列表无数据、首次进入、未选中目标等场景
 */
export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
  compact = false,
}: EmptyStateProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'flex h-full w-full flex-col items-center justify-center gap-3 text-center',
        compact ? 'px-3 py-6' : 'px-4 py-12 sm:py-16',
        className,
      )}
    >
      <div
        className={cn(
          'flex items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-lg shadow-emerald-500/20',
          compact ? 'h-12 w-12' : 'h-16 w-16 sm:h-20 sm:w-20',
        )}
        aria-hidden="true"
      >
        {icon ?? <Inbox className={compact ? 'h-6 w-6' : 'h-8 w-8 sm:h-10 sm:w-10'} />}
      </div>
      <div className="space-y-1 max-w-sm">
        <p className={cn('font-semibold text-foreground', compact ? 'text-xs' : 'text-sm sm:text-base')}>
          {title}
        </p>
        {description && (
          <p className={cn('text-muted-foreground', compact ? 'text-[10px]' : 'text-xs sm:text-sm')}>
            {description}
          </p>
        )}
      </div>
      {action && <div className="mt-1">{action}</div>}
    </div>
  )
}

// ============= ErrorState =============
export interface ErrorStateProps {
  title?: string
  description?: string
  onRetry?: () => void
  className?: string
  compact?: boolean
}

/**
 * 错误状态：用于加载失败、接口异常、操作失败
 */
export function ErrorState({
  title = '加载失败',
  description = '发生了一些错误，请稍后重试',
  onRetry,
  className,
  compact = false,
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      aria-live="assertive"
      className={cn(
        'flex h-full w-full flex-col items-center justify-center gap-3 text-center',
        compact ? 'px-3 py-6' : 'px-4 py-12 sm:py-16',
        className,
      )}
    >
      <div
        className={cn(
          'flex items-center justify-center rounded-2xl bg-gradient-to-br from-rose-500 to-red-600 text-white shadow-lg shadow-rose-500/20',
          compact ? 'h-12 w-12' : 'h-16 w-16 sm:h-20 sm:w-20',
        )}
        aria-hidden="true"
      >
        <AlertCircle className={compact ? 'h-6 w-6' : 'h-8 w-8 sm:h-10 sm:w-10'} />
      </div>
      <div className="space-y-1 max-w-sm">
        <p className={cn('font-semibold text-foreground', compact ? 'text-xs' : 'text-sm sm:text-base')}>
          {title}
        </p>
        <p className={cn('text-muted-foreground', compact ? 'text-[10px]' : 'text-xs sm:text-sm')}>
          {description}
        </p>
      </div>
      {onRetry && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onRetry}
          className="mt-1 h-8 gap-1.5 border-emerald-500/40 text-emerald-600 hover:bg-emerald-500/10 dark:text-emerald-400 focus-visible:ring-2 focus-visible:ring-emerald-500/40"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          重试
        </Button>
      )}
    </div>
  )
}

// ============= LoadingState =============
export interface LoadingStateProps {
  /** skeleton 行数，默认 3 */
  rows?: number
  /** 顶部标题（可选） */
  title?: string
  className?: string
}

/**
 * 加载状态：显示标题 + 多行 skeleton 占位
 */
export function LoadingState({ rows = 3, title, className }: LoadingStateProps) {
  const safeRows = Math.max(1, Math.min(rows, 12))
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className={cn('flex h-full w-full flex-col items-center justify-center gap-4 px-4 py-12 sm:py-16 text-center', className)}
    >
      <div
        className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-lg shadow-emerald-500/20"
        aria-hidden="true"
      >
        <Loader2 className="h-7 w-7 animate-spin" />
      </div>
      {title && (
        <p className="text-sm font-medium text-foreground">{title}</p>
      )}
      <div className="w-full max-w-md space-y-2.5" aria-hidden="true">
        {Array.from({ length: safeRows }).map((_, i) => (
          <Skeleton
            key={i}
            className={cn('h-3 rounded-full', i === safeRows - 1 ? 'w-2/3' : 'w-full')}
          />
        ))}
      </div>
      <span className="sr-only">加载中，请稍候</span>
    </div>
  )
}

// ============= SectionSkeleton =============
export interface SectionSkeletonProps {
  rows?: number
  className?: string
}

/**
 * 区块加载骨架：用于嵌入到卡片/区块内的轻量占位（无图标、无标题）
 */
export function SectionSkeleton({ rows = 3, className }: SectionSkeletonProps) {
  const safeRows = Math.max(1, Math.min(rows, 12))
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className={cn('w-full space-y-2.5', className)}
    >
      {Array.from({ length: safeRows }).map((_, i) => (
        <div key={i} className="flex items-center gap-2.5">
          <Skeleton className="h-7 w-7 shrink-0 rounded-full" />
          <div className="flex-1 space-y-1.5">
            <Skeleton className="h-3 w-1/3" />
            <Skeleton className={cn('h-3', i === safeRows - 1 ? 'w-1/2' : 'w-full')} />
          </div>
        </div>
      ))}
      <span className="sr-only">加载中，请稍候</span>
    </div>
  )
}
