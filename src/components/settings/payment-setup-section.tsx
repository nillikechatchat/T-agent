'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  CheckCircle2,
  CircleAlert,
  CreditCard,
  ExternalLink,
  KeyRound,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'

interface ChannelStatus {
  id: string
  label: string
  enabled: boolean
  readyForSales: boolean
  missing: string[]
  webhookPath: string
  hint: string
}

interface SetupStatus {
  plansConfigured: boolean
  planCount: number
  appUrlConfigured: boolean
  channels: ChannelStatus[]
  checklist: Array<{ key: string; label: string; done: boolean }>
  salesReadiness?: {
    canPublishPricing: boolean
    canCollectOnline: boolean
    canConvertVisitors: boolean
    canConvertToPaid?: boolean
    activeInvites?: number
    requiresInvite?: boolean
  }
}

export function PaymentSetupSection() {
  const [status, setStatus] = useState<SetupStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const data = await api<SetupStatus>('/api/admin/payment-setup')
      setStatus(data)
    } catch (e) {
      setError((e as Error).message || '加载支付配置状态失败')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  if (error) {
    return (
      <Card className="border-amber-500/30">
        <CardContent className="flex items-start gap-2 p-4 text-xs text-amber-700 dark:text-amber-300">
          <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </CardContent>
      </Card>
    )
  }

  if (loading && !status) return <Skeleton className="h-64 rounded-xl" />
  if (!status) return null

  const doneCount = status.checklist.filter((item) => item.done).length
  const readiness = status.salesReadiness

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <span className="flex h-6 w-6 items-center justify-center rounded bg-violet-500/15 text-violet-600 dark:text-violet-400">
                <KeyRound className="h-3.5 w-3.5" />
              </span>
              支付上线向导
            </CardTitle>
            <CardDescription className="mt-1 text-xs">
              只读检查支付环境变量与套餐配置，不显示或保存任何密钥；敏感项请在部署环境配置
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="text-[10px]">
              就绪 {doneCount}/{status.checklist.length}
            </Badge>
            <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
              <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
              刷新
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {readiness && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/8 px-3 py-2.5 text-xs">
            <span className="font-semibold text-emerald-800 dark:text-emerald-300">商业化就绪度</span>
            <Badge variant="outline" className={cn('text-[10px]', readiness.canPublishPricing ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'text-muted-foreground')}>
              {readiness.canPublishPricing ? '可发布定价页' : '套餐不可售卖'}
            </Badge>
            <Badge variant="outline" className={cn('text-[10px]', readiness.canCollectOnline ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'text-muted-foreground')}>
              {readiness.canCollectOnline ? '可在线收款' : '仅人工开通'}
            </Badge>
            <Badge variant="outline" className={cn('text-[10px]', readiness.canConvertVisitors ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'text-muted-foreground')}>
              {readiness.canConvertVisitors ? '访客可注册体验' : '访客注册未打通'}
            </Badge>
            <Badge variant="outline" className={cn('text-[10px]', readiness.canConvertToPaid ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'text-muted-foreground')}>
              {readiness.canConvertToPaid ? '可完成付费转化' : '付费转化待配置'}
            </Badge>
            </div>
            {!readiness.canConvertVisitors && readiness.requiresInvite && (
              <p className="text-[11px] text-muted-foreground">
                当前自助注册要求邀请码，但暂无可用邀请码；请在「用户管理 → 邀请码管理」生成后，访客才能完成注册与转化。
              </p>
            )}
            {readiness.canPublishPricing && !readiness.canCollectOnline && (
              <p className="text-[11px] text-muted-foreground">
                已配置可售套餐，但尚未启用在线支付；访客可注册体验并申请试用，正式升级需人工转账开通。
              </p>
            )}
          </div>
        )}
        <div className="grid gap-2 sm:grid-cols-2">
          {status.checklist.map((item) => (
            <div
              key={item.key}
              className="flex items-center gap-2 rounded-lg border border-border/60 bg-muted/20 px-3 py-2 text-xs"
            >
              {item.done ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
              ) : (
                <CircleAlert className="h-4 w-4 shrink-0 text-amber-500" />
              )}
              <span className={cn(item.done ? 'text-foreground' : 'text-muted-foreground')}>{item.label}</span>
            </div>
          ))}
        </div>

        <div className="space-y-2">
          {status.channels.map((channel) => (
            <div key={channel.id} className="rounded-xl border border-border/60 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                    <CreditCard className="h-3.5 w-3.5" />
                  </span>
                  <span className="text-xs font-semibold">{channel.label}</span>
                  {channel.readyForSales ? (
                    <Badge variant="outline" className="border-emerald-500/20 bg-emerald-500/10 text-[10px] text-emerald-700 dark:text-emerald-300">
                      可收款
                    </Badge>
                  ) : channel.enabled ? (
                    <Badge variant="outline" className="border-amber-500/20 bg-amber-500/10 text-[10px] text-amber-700 dark:text-amber-300">
                      待配套餐
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="text-[10px] text-muted-foreground">
                      未配置
                    </Badge>
                  )}
                </div>
                {channel.webhookPath && (
                  <a
                    href={channel.webhookPath}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-mono text-[10px] text-sky-600 hover:underline dark:text-sky-400"
                  >
                    {channel.webhookPath}
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
              <p className="mt-2 text-[11px] text-muted-foreground">{channel.hint}</p>
              {channel.missing.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1">
                  {channel.missing.map((key) => (
                    <code
                      key={key}
                      className="rounded border border-border bg-muted/50 px-1.5 py-0.5 text-[10px] text-muted-foreground"
                    >
                      {key}
                    </code>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>

        <div className="flex items-start gap-2 rounded-lg border border-border/60 bg-muted/20 px-3 py-2 text-[11px] text-muted-foreground">
          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
          <span>
            参考 <code className="font-mono">.env.example</code> 配置支付环境变量。修改后需重启服务；回调地址需使用公网可达 HTTPS 域名。
          </span>
        </div>
      </CardContent>
    </Card>
  )
}
