'use client'

import { useEffect, useState, useCallback } from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { api } from '@/lib/api'
import { useCurrentUserRole } from '@/lib/use-current-user-role'
import {
  Package,
  CheckCircle2,
  AlertCircle,
  Cpu,
  Puzzle,
  TrendingUp,
  Clock,
} from 'lucide-react'
import type { SkillStats } from './types'

export function SkillsDashboard() {
  const isAdmin = useCurrentUserRole() === 'admin'
  const [stats, setStats] = useState<SkillStats | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    if (!isAdmin) {
      setStats(null)
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      const res = await api<{ stats: SkillStats }>('/api/skills/stats')
      setStats(res.stats)
    } catch {
      setStats(null)
    } finally {
      setLoading(false)
    }
  }, [isAdmin])

  useEffect(() => {
    if (isAdmin) load()
  }, [load, isAdmin])

  if (!isAdmin) return null

  if (loading) {
    return (
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {Array.from({ length: 4 }).map((_, i) => (
          <Card key={i}><CardContent className="p-4"><Skeleton className="h-16 w-full" /></CardContent></Card>
        ))}
      </div>
    )
  }

  if (!stats) return null

  const cards = [
    { label: '总技能数', value: stats.total, icon: Package, sub: `${stats.enabled} 启用 / ${stats.disabled} 禁用` },
    { label: '内置技能', value: stats.builtin, icon: Cpu, sub: '系统自带' },
    { label: '自定义技能', value: stats.custom, icon: Puzzle, sub: '用户创建' },
    { label: '启用率', value: `${stats.total > 0 ? Math.round((stats.enabled / stats.total) * 100) : 0}%`, icon: TrendingUp, sub: '活跃技能占比' },
  ]

  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
      {cards.map((c) => (
        <Card key={c.label} className="shadow-none">
          <CardContent className="p-4 flex items-start gap-3">
            <div className="size-9 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
              <c.icon className="size-4 text-primary" />
            </div>
            <div className="min-w-0">
              <div className="text-2xl font-bold tracking-tight">{c.value}</div>
              <div className="text-xs text-muted-foreground mt-0.5">{c.label}</div>
              <div className="text-[10px] text-muted-foreground/60 mt-0.5">{c.sub}</div>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  )
}
