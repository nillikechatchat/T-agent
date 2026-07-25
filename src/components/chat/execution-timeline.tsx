'use client'

// ====================================================
// 执行过程可视化组件
// 展示 Agent 的思考链、工具调用、执行进度
// ====================================================

import { useState } from 'react'
import { cn } from '@/lib/utils'
import {
  Loader2,
  Check,
  X,
  Brain,
  Wrench,
  MessageSquare,
  ChevronDown,
  AlertTriangle,
  RotateCcw,
  Zap,
} from 'lucide-react'

// ====================================================
// 类型定义
// ====================================================

export type StepType = 'thinking' | 'tool_call' | 'response' | 'error'
export type StepStatus = 'pending' | 'running' | 'completed' | 'failed'

export interface ExecutionStep {
  id: string
  type: StepType
  status: StepStatus
  content: string
  toolName?: string
  toolArgs?: Record<string, unknown>
  toolResult?: unknown
  duration?: number
  tokenCount?: number
}

// ====================================================
// 阶段指示器
// ====================================================

const STAGE_CONFIG = {
  thinking: { icon: Brain, label: '思考中', color: 'text-violet-500', bg: 'bg-violet-500/10' },
  tool_call: { icon: Wrench, label: '调用工具', color: 'text-blue-500', bg: 'bg-blue-500/10' },
  response: { icon: MessageSquare, label: '生成回复', color: 'text-emerald-500', bg: 'bg-emerald-500/10' },
  error: { icon: AlertTriangle, label: '出错', color: 'text-rose-500', bg: 'bg-rose-500/10' },
}

export function StageIndicator({ currentStage }: { currentStage: StepType }) {
  const stages: StepType[] = ['thinking', 'tool_call', 'response']
  const currentIndex = stages.indexOf(currentStage === 'error' ? 'response' : currentStage)

  return (
    <div className="flex items-center gap-1 mb-2">
      {stages.map((stage, i) => {
        const config = STAGE_CONFIG[stage]
        const Icon = config.icon
        const isActive = i === currentIndex
        const isPast = i < currentIndex

        return (
          <div key={stage} className="flex items-center gap-1">
            {i > 0 && (
              <div className={cn('w-4 h-px', isPast ? 'bg-emerald-500' : 'bg-border')} />
            )}
            <div className={cn(
              'flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium transition-all',
              isActive ? `${config.bg} ${config.color}` : isPast ? 'bg-emerald-500/10 text-emerald-500' : 'bg-muted/50 text-muted-foreground'
            )}>
              {isActive ? (
                <Loader2 className="h-2.5 w-2.5 animate-spin" />
              ) : isPast ? (
                <Check className="h-2.5 w-2.5" />
              ) : (
                <Icon className="h-2.5 w-2.5" />
              )}
              {config.label}
            </div>
          </div>
        )
      })}
    </div>
  )
}

// ====================================================
// 进度指示器
// ====================================================

export function StepProgress({ steps }: { steps: ExecutionStep[] }) {
  if (steps.length <= 1) return null

  const completed = steps.filter((s) => s.status === 'completed').length
  const failed = steps.some((s) => s.status === 'failed')

  return (
    <div className="flex items-center gap-2 mb-2 px-1">
      <div className="flex gap-0.5 flex-1">
        {steps.map((step, i) => (
          <div
            key={step.id}
            className={cn(
              'h-1 flex-1 rounded-full transition-all',
              step.status === 'completed' ? 'bg-emerald-500' :
              step.status === 'failed' ? 'bg-rose-500' :
              step.status === 'running' ? 'bg-amber-500 animate-pulse' :
              'bg-muted'
            )}
            title={`Step ${i + 1}: ${step.type}`}
          />
        ))}
      </div>
      <span className={cn(
        'text-[10px] font-mono shrink-0',
        failed ? 'text-rose-500' : 'text-muted-foreground'
      )}>
        {completed}/{steps.length}
      </span>
    </div>
  )
}

// ====================================================
// 思考链面板
// ====================================================

function ThinkingStepView({ step }: { step: ExecutionStep }) {
  const [expanded, setExpanded] = useState(step.status === 'running')

  return (
    <div className="rounded-lg border border-violet-500/20 bg-violet-500/5 overflow-hidden">
      <button
        onClick={() => setExpanded(!expanded)}
        className="flex w-full items-center gap-1.5 px-2.5 py-1.5 text-left hover:bg-violet-500/10 transition-colors"
      >
        {step.status === 'running' ? (
          <Loader2 className="h-3 w-3 text-violet-500 animate-spin shrink-0" />
        ) : (
          <Brain className="h-3 w-3 text-violet-500 shrink-0" />
        )}
        <span className="text-[11px] font-medium text-violet-600 dark:text-violet-400">
          {step.status === 'running' ? '思考中...' : '已深度思考'}
        </span>
        {step.duration && (
          <span className="text-[10px] text-muted-foreground ml-1">
            {step.duration >= 1000 ? `${(step.duration / 1000).toFixed(1)}s` : `${step.duration}ms`}
          </span>
        )}
        <ChevronDown className={cn(
          'h-3 w-3 text-muted-foreground transition-transform ml-auto',
          !expanded && '-rotate-90'
        )} />
      </button>
      <div className={cn(
        'grid transition-[grid-template-rows] duration-200 ease-out',
        expanded ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
      )}>
        <div className="overflow-hidden">
          <div className="px-2.5 pb-2 pt-0.5">
            <div className="text-[11px] text-muted-foreground/70 leading-relaxed whitespace-pre-wrap font-mono">
              {step.content}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

// ====================================================
// 工具调用面板
// ====================================================

function ToolCallStepView({ step, onRetry }: { step: ExecutionStep; onRetry?: (id: string) => void }) {
  const [expanded, setExpanded] = useState(false)
  const isPending = step.status === 'pending' || step.status === 'running'
  const isFailed = step.status === 'failed'

  return (
    <div className={cn(
      'rounded-lg border overflow-hidden',
      isFailed ? 'border-rose-500/20 bg-rose-500/5' : 'border-blue-500/20 bg-blue-500/5'
    )}>
      <button
        onClick={() => setExpanded(!expanded)}
        className="flex w-full items-center gap-1.5 px-2.5 py-1.5 text-left hover:bg-blue-500/10 transition-colors"
      >
        {isPending ? (
          <Loader2 className="h-3 w-3 text-amber-500 animate-spin shrink-0" />
        ) : isFailed ? (
          <X className="h-3 w-3 text-rose-500 shrink-0" />
        ) : (
          <Check className="h-3 w-3 text-emerald-500 shrink-0" />
        )}
        <Wrench className="h-3 w-3 text-blue-500 shrink-0" />
        <span className="text-[11px] font-mono font-semibold text-foreground/90 shrink-0">
          {step.toolName || '工具调用'}
        </span>
        {step.content && (
          <span className="text-[10px] text-muted-foreground truncate flex-1 min-w-0">
            {step.content.length > 50 ? step.content.slice(0, 50) + '...' : step.content}
          </span>
        )}
        {step.tokenCount && (
          <span className="text-[9px] text-muted-foreground shrink-0 flex items-center gap-0.5">
            <Zap className="h-2.5 w-2.5" />
            {step.tokenCount}
          </span>
        )}
        <ChevronDown className={cn(
          'h-3 w-3 text-muted-foreground transition-transform shrink-0',
          !expanded && '-rotate-90'
        )} />
      </button>
      <div className={cn(
        'grid transition-[grid-template-rows] duration-200 ease-out',
        expanded ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
      )}>
        <div className="overflow-hidden">
          <div className="px-2.5 pb-2 pt-0.5 space-y-1.5">
            {step.toolArgs && Object.keys(step.toolArgs).length > 0 && (
              <div className="text-[10px] font-mono">
                <div className="text-muted-foreground">参数</div>
                <pre className="mt-0.5 whitespace-pre-wrap break-all text-foreground/70 bg-background/50 rounded p-1.5">
                  {JSON.stringify(step.toolArgs, null, 2)}
                </pre>
              </div>
            )}
            {step.toolResult !== undefined && (
              <div className="text-[10px] font-mono">
                <div className="text-muted-foreground">结果</div>
                <pre className={cn(
                  'mt-0.5 whitespace-pre-wrap break-all bg-background/50 rounded p-1.5',
                  isFailed ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'
                )}>
                  {typeof step.toolResult === 'string'
                    ? step.toolResult
                    : JSON.stringify(step.toolResult, null, 2)}
                </pre>
              </div>
            )}
            {isFailed && onRetry && (
              <button
                onClick={() => onRetry(step.id)}
                className="flex items-center gap-1 text-[10px] text-rose-600 dark:text-rose-400 hover:underline"
              >
                <RotateCcw className="h-2.5 w-2.5" />
                重试
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

// ====================================================
// 错误面板
// ====================================================

function ErrorStepView({ step, onRetry }: { step: ExecutionStep; onRetry?: (id: string) => void }) {
  return (
    <div className="rounded-lg border border-rose-500/20 bg-rose-500/5 p-2.5">
      <div className="flex items-start gap-1.5">
        <AlertTriangle className="h-3.5 w-3.5 text-rose-500 shrink-0 mt-0.5" />
        <div className="flex-1 min-w-0">
          <div className="text-[11px] font-medium text-rose-600 dark:text-rose-400 mb-0.5">
            执行出错
          </div>
          <div className="text-[10px] text-muted-foreground whitespace-pre-wrap">
            {step.content}
          </div>
          {onRetry && (
            <button
              onClick={() => onRetry(step.id)}
              className="flex items-center gap-1 mt-1.5 text-[10px] text-rose-600 dark:text-rose-400 hover:underline"
            >
              <RotateCcw className="h-2.5 w-2.5" />
              重试
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

// ====================================================
// 主组件
// ====================================================

export function ExecutionTimeline({
  steps,
  currentStage,
  onRetry,
}: {
  steps: ExecutionStep[]
  currentStage?: StepType
  onRetry?: (stepId: string) => void
}) {
  if (!steps || steps.length === 0) return null

  const activeStage = currentStage || steps[steps.length - 1]?.type || 'response'

  return (
    <div className="mb-2 space-y-1.5">
      <StageIndicator currentStage={activeStage} />
      <StepProgress steps={steps} />
      {steps.map((step) => {
        switch (step.type) {
          case 'thinking':
            return <ThinkingStepView key={step.id} step={step} />
          case 'tool_call':
            return <ToolCallStepView key={step.id} step={step} onRetry={onRetry} />
          case 'error':
            return <ErrorStepView key={step.id} step={step} onRetry={onRetry} />
          default:
            return null
        }
      })}
    </div>
  )
}
