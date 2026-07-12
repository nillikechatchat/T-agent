'use client'

import { useState, useEffect } from 'react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { BarChart3, TrendingUp, Users, MessageSquare, Brain, Clock } from 'lucide-react'

interface PlatformStats {
  totalAgents: number
  activeAgents: number
  totalConversations: number
  totalMessages: number
  avgResponseTime: number
  successRate: number
  totalCost: number
  dailyActiveUsers: number
}

export default function PlatformStatsPage() {
  const [loading, setLoading] = useState(true)
  const [stats, setStats] = useState<PlatformStats>({
    totalAgents: 0,
    activeAgents: 0,
    totalConversations: 0,
    totalMessages: 0,
    avgResponseTime: 0,
    successRate: 0,
    totalCost: 0,
    dailyActiveUsers: 0,
  })

  useEffect(() => {
    api<PlatformStats>('/api/analytics')
      .then(setStats)
      .catch((e) => {
        toast.error('加载统计数据失败', { description: e.message })
      })
      .finally(() => setLoading(false))
  }, [])

  if (loading) {
    return (
      <div className="grid grid-cols-2 gap-4">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-32 rounded-xl" />
        ))}
      </div>
    )
  }

  const metrics = [
    { label: '智能体总数', value: stats.totalAgents, icon: Users, color: 'text-blue-500' },
    { label: '活跃智能体', value: stats.activeAgents, icon: Brain, color: 'text-emerald-500' },
    { label: '对话总数', value: stats.totalConversations, icon: MessageSquare, color: 'text-violet-500' },
    { label: '消息总数', value: stats.totalMessages.toLocaleString(), icon: BarChart3, color: 'text-amber-500' },
    { label: '平均响应时间', value: `${(stats.avgResponseTime / 1000).toFixed(1)}s`, icon: Clock, color: 'text-cyan-500' },
    { label: '成功率', value: `${stats.successRate}%`, icon: TrendingUp, color: stats.successRate >= 90 ? 'text-emerald-500' : 'text-rose-500' },
  ]

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4">
        {metrics.map((metric) => {
          const Icon = metric.icon
          return (
            <Card key={metric.label}>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  {metric.label}
                </CardTitle>
                <Icon className={`h-5 w-5 ${metric.color}`} />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{metric.value}</div>
              </CardContent>
            </Card>
          )
        })}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <TrendingUp className="h-5 w-5" /> 成本概览
          </CardTitle>
          <CardDescription>平台累计 API 调用成本</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex items-center justify-between">
            <div>
              <div className="text-3xl font-bold text-emerald-600">￥{stats.totalCost.toFixed(2)}</div>
              <div className="text-xs text-muted-foreground mt-1">累计总成本</div>
            </div>
            <div>
              <div className="text-lg font-semibold">{stats.dailyActiveUsers}</div>
              <div className="text-xs text-muted-foreground mt-1">日活跃用户</div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
