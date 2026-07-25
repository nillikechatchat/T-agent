'use client'

// ====================================================
// 人机协作确认弹窗
// Agent 请求执行高风险操作时暂停，等待用户确认
// ====================================================

import { useEffect, useState } from 'react'
import { cn } from '@/lib/utils'
import { useAppStore } from '@/lib/store'
import type { PendingConfirmation } from '@/lib/store'
import {
  AlertTriangle,
  Shield,
  Check,
  X,
  Loader2,
  Wrench,
} from 'lucide-react'

// ====================================================
// 风险等级样式
// ====================================================

const RISK_STYLES = {
  low: { color: 'text-blue-500', bg: 'bg-blue-500/10', border: 'border-blue-500/30', label: '低风险' },
  medium: { color: 'text-amber-500', bg: 'bg-amber-500/10', border: 'border-amber-500/30', label: '中风险' },
  high: { color: 'text-rose-500', bg: 'bg-rose-500/10', border: 'border-rose-500/30', label: '高风险' },
}

// ====================================================
// 单个确认卡片
// ====================================================

function ConfirmationCard({
  confirmation,
  onApprove,
  onReject,
}: {
  confirmation: PendingConfirmation
  onApprove: () => void
  onReject: () => void
}) {
  const [timeLeft, setTimeLeft] = useState(300)
  const risk = RISK_STYLES[confirmation.riskLevel] || RISK_STYLES.medium

  useEffect(() => {
    const timer = setInterval(() => {
      const remaining = Math.max(0, Math.floor((confirmation.requestedAt + 300000 - Date.now()) / 1000))
      setTimeLeft(remaining)
      if (remaining <= 0) {
        onReject()
      }
    }, 1000)
    return () => clearInterval(timer)
  }, [confirmation.requestedAt, onReject])

  const minutes = Math.floor(timeLeft / 60)
  const seconds = timeLeft % 60

  return (
    <div className={cn('rounded-lg border p-3 animate-in slide-in-from-bottom-2', risk.border, risk.bg)}>
      <div className="flex items-start gap-2">
        <Shield className={cn('h-4 w-4 shrink-0 mt-0.5', risk.color)} />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <span className={cn('text-xs font-semibold', risk.color)}>
              {risk.label}
            </span>
            <span className="text-[10px] text-muted-foreground">
              {confirmation.toolName}
            </span>
            <span className={cn(
              'ml-auto text-[10px] font-mono tabular-nums',
              timeLeft < 60 ? 'text-rose-500' : 'text-muted-foreground'
            )}>
              {minutes}:{seconds.toString().padStart(2, '0')}
            </span>
          </div>
          <p className="text-[11px] text-foreground/80 mb-2 break-all">
            {confirmation.description}
          </p>
          <div className="flex gap-2">
            <button
              onClick={onApprove}
              className="flex items-center gap-1 px-3 py-1 rounded-md bg-emerald-500 text-white text-[11px] font-medium hover:bg-emerald-600 transition-colors"
            >
              <Check className="h-3 w-3" />
              允许
            </button>
            <button
              onClick={onReject}
              className="flex items-center gap-1 px-3 py-1 rounded-md bg-rose-500 text-white text-[11px] font-medium hover:bg-rose-600 transition-colors"
            >
              <X className="h-3 w-3" />
              拒绝
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

// ====================================================
// 主组件
// ====================================================

export function CollabConfirmDialog() {
  const { pendingConfirmations, resolveConfirmation } = useAppStore()

  if (pendingConfirmations.length === 0) return null

  return (
    <div className="fixed bottom-20 right-4 z-50 w-80 space-y-2">
      {pendingConfirmations.map((conf) => (
        <ConfirmationCard
          key={conf.id}
          confirmation={conf}
          onApprove={() => {
            resolveConfirmation(conf.id, true)
            // TODO: 通知后端继续执行
          }}
          onReject={() => {
            resolveConfirmation(conf.id, false)
            // TODO: 通知后端取消操作
          }}
        />
      ))}
    </div>
  )
}
