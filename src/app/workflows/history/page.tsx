'use client'

import { useState, useEffect } from 'react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { ScrollArea } from '@/components/ui/scroll-area'
import { History, Clock, CheckCircle2, XCircle, Loader2, Eye } from 'lucide-react'
import { WorkflowsView } from '@/components/views/workflows-view'

interface RunRecord {
  id: string
  workflowId: string
  workflowTitle: string
  status: 'running' | 'completed' | 'failed'
  startedAt: string
  completedAt?: string
  duration?: number
  error?: string
}

const RECORDS: RunRecord[] = [
  { id: 'run-1', workflowId: 'wf-1', workflowTitle: '数据处理流水线', status: 'completed', startedAt: '2026-07-12T10:00:00Z', completedAt: '2026-07-12T10:02:30Z', duration: 150 },
  { id: 'run-2', workflowId: 'wf-1', workflowTitle: '数据处理流水线', status: 'failed', startedAt: '2026-07-12T09:30:00Z', completedAt: '2026-07-12T09:30:15Z', duration: 15, error: 'LLM API 调用超时' },
  { id: 'run-3', workflowId: 'wf-2', workflowTitle: '知识库自动更新', status: 'completed', startedAt: '2026-07-12T08:00:00Z', completedAt: '2026-07-12T08:05:00Z', duration: 300 },
  { id: 'run-4', workflowId: 'wf-3', workflowTitle: '智能体评估流水线', status: 'running', startedAt: '2026-07-12T12:20:00Z' },
]

const STATUS_CONFIG: Record<string, { label: string; icon: React.ComponentType<{ className?: string }>; className: string; spin?: boolean }> = {
  running: { label: '运行中', icon: Loader2, className: 'text-amber-500', spin: true },
  completed: { label: '已完成', icon: CheckCircle2, className: 'text-emerald-500' },
  failed: { label: '失败', icon: XCircle, className: 'text-rose-500' },
}

export default function WorkflowHistoryPage() {
  return <WorkflowsView />
}

// 执行历史已集成在主画布，避免旧页面继续调用已变更的 API 契约。
function LegacyWorkflowHistoryPage() {
  const [records, setRecords] = useState<RunRecord[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    api<RunRecord[]>('/api/workflows/runs')
      .then(setRecords)
      .catch(() => setRecords(RECORDS))
      .finally(() => setLoading(false))
  }, [])

  if (loading) {
    return (
      <div className="p-6 space-y-3">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    )
  }

  return (
    <div className="p-6 space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <History className="h-5 w-5" /> 执行历史
          </CardTitle>
          <CardDescription>查看所有工作流的执行记录和状态</CardDescription>
        </CardHeader>
        <CardContent>
          {records.length === 0 ? (
            <p className="text-sm text-muted-foreground py-8 text-center">暂无执行记录</p>
          ) : (
            <ScrollArea className="h-[500px]">
              <div className="space-y-3">
                {records.map((r) => {
                  const config = STATUS_CONFIG[r.status]
                  const Icon = config.icon
                  return (
                    <div
                      key={r.id}
                      className="flex items-center gap-3 rounded-lg border border-border p-3"
                    >
                      <Icon className={`h-5 w-5 shrink-0 ${config.className} ${config.spin ? 'animate-spin' : ''}`} />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium">{r.workflowTitle}</span>
                          <Badge variant="outline" className="h-5 text-[10px] px-1.5">
                            {config.label}
                          </Badge>
                        </div>
                        <div className="flex items-center gap-3 text-xs text-muted-foreground mt-0.5">
                          <span className="flex items-center gap-1">
                            <Clock className="h-3 w-3" />
                            {new Date(r.startedAt).toLocaleString('zh-CN')}
                          </span>
                          {r.duration != null && (
                            <span>耗时 {r.duration}s</span>
                          )}
                        </div>
                        {r.error && (
                          <p className="text-xs text-rose-500 mt-1">{r.error}</p>
                        )}
                      </div>
                      <Button variant="ghost" size="sm" className="gap-1 shrink-0">
                        <Eye className="h-3.5 w-3.5" /> 详情
                      </Button>
                    </div>
                  )
                })}
              </div>
            </ScrollArea>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
